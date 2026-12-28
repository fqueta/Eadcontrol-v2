import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Play,
  Search,
  Unlock,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { apiKeysService } from '@/services/apiKeysService';
import type {
  ExternalRequestResult,
  OpenApiMethod,
  OpenApiOperation,
  OpenApiParameter,
} from '@/types/apiKeys';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

interface EndpointEntry {
  id: string;
  path: string;
  method: OpenApiMethod;
  tag: string;
  operation: OpenApiOperation;
}

const HTTP_METHODS: OpenApiMethod[] = ['get', 'post', 'put', 'patch', 'delete'];

function methodBadgeClass(method: OpenApiMethod): string {
  switch (method) {
    case 'get':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
    case 'post':
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30';
    case 'put':
    case 'patch':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30';
    case 'delete':
      return 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30';
  }
}

function buildResolvedPath(path: string, pathParams: Record<string, string>): string {
  return path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const val = pathParams[name]?.trim();
    return val ? encodeURIComponent(val) : `{${name}}`;
  });
}

function buildQueryString(queryParams: Record<string, string>): string {
  const sp = new URLSearchParams();
  Object.entries(queryParams).forEach(([k, v]) => {
    if (v.trim() !== '') sp.append(k, v.trim());
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export default function ApiDocs() {
  const location = useLocation();
  const { toast } = useToast();

  const initialKey = (location.state as { testApiKey?: string } | null)?.testApiKey ?? '';
  const [testApiKey, setTestApiKey] = useState(initialKey);
  const [showKey, setShowKey] = useState(false);

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [pathParams, setPathParams] = useState<Record<string, string>>({});
  const [queryParams, setQueryParams] = useState<Record<string, string>>({});
  const [requestBody, setRequestBody] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ExternalRequestResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { data: spec, isLoading, error } = useQuery({
    queryKey: ['openapi-spec'],
    queryFn: () => apiKeysService.getOpenApiSpec(),
    staleTime: 60_000,
  });

  const baseUrl = spec?.servers?.[0]?.url ?? apiKeysService.getBaseApiUrl();
  const specUrl = apiKeysService.getOpenApiSpecUrl();
  const standaloneUrl = apiKeysService.getStandaloneDocsUrl();

  const endpoints = useMemo<EndpointEntry[]>(() => {
    if (!spec?.paths) return [];
    const list: EndpointEntry[] = [];
    Object.entries(spec.paths).forEach(([path, item]) => {
      HTTP_METHODS.forEach((method) => {
        const operation = item?.[method];
        if (!operation) return;
        list.push({
          id: `${method.toUpperCase()} ${path}`,
          path,
          method,
          tag: operation.tags?.[0] ?? 'Geral',
          operation,
        });
      });
    });
    return list;
  }, [spec]);

  const groupedEndpoints = useMemo(() => {
    const q = search.trim().toLowerCase();
    const groups: Record<string, EndpointEntry[]> = {};
    endpoints.forEach((ep) => {
      if (q) {
        const hay = `${ep.path} ${ep.method} ${ep.operation.summary ?? ''} ${ep.operation['x-scope'] ?? ''} ${ep.tag}`.toLowerCase();
        if (!hay.includes(q)) return;
      }
      if (!groups[ep.tag]) groups[ep.tag] = [];
      groups[ep.tag].push(ep);
    });
    return groups;
  }, [endpoints, search]);

  useEffect(() => {
    if (!selectedId && endpoints.length > 0) {
      setSelectedId(endpoints[0].id);
    }
  }, [endpoints, selectedId]);

  const activeEndpoint = useMemo(
    () => endpoints.find((ep) => ep.id === selectedId) ?? null,
    [endpoints, selectedId]
  );

  useEffect(() => {
    if (!activeEndpoint) return;
    setPathParams({});
    setQueryParams({});
    setResult(null);
    const example = activeEndpoint.operation.requestBody?.content?.['application/json']?.example;
    setRequestBody(example ? JSON.stringify(example, null, 2) : '');
  }, [activeEndpoint]);

  const requiresAuth = Boolean(
    activeEndpoint?.operation.security && activeEndpoint.operation.security.length > 0
  );

  const parameters = activeEndpoint?.operation.parameters ?? [];
  const pathParameters = parameters.filter((p) => p.in === 'path');
  const queryParameters = parameters.filter((p) => p.in === 'query');

  const resolvedPath = activeEndpoint
    ? buildResolvedPath(activeEndpoint.path, pathParams)
    : '';
  const queryString = buildQueryString(queryParams);
  const fullTargetUrl = `${baseUrl}${resolvedPath}${queryString}`;

  const curlSnippet = useMemo(() => {
    if (!activeEndpoint) return '';
    const lines = [`curl -X ${activeEndpoint.method.toUpperCase()} "${fullTargetUrl}"`];
    if (requiresAuth) {
      lines.push(`  -H "X-API-Key: ${testApiKey.trim() || 'SUA_CHAVE_API'}"`);
    }
    lines.push('  -H "Accept: application/json"');
    if (['post', 'put', 'patch'].includes(activeEndpoint.method) && requestBody.trim()) {
      lines.push('  -H "Content-Type: application/json"');
      lines.push(`  -d '${requestBody.trim()}'`);
    }
    return lines.join(' \\\n');
  }, [activeEndpoint, fullTargetUrl, requiresAuth, testApiKey, requestBody]);

  const jsSnippet = useMemo(() => {
    if (!activeEndpoint) return '';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (requiresAuth) {
      headers['X-API-Key'] = testApiKey.trim() || 'SUA_CHAVE_API';
    }
    const hasBody = ['post', 'put', 'patch'].includes(activeEndpoint.method) && requestBody.trim();
    if (hasBody) {
      headers['Content-Type'] = 'application/json';
    }
    return `const response = await fetch("${fullTargetUrl}", {\n  method: "${activeEndpoint.method.toUpperCase()}",\n  headers: ${JSON.stringify(headers, null, 4).replace(/\n/g, '\n  ')}${hasBody ? `,\n  body: JSON.stringify(${requestBody.trim().replace(/\n/g, '\n  ')})` : ''}\n});\nconst data = await response.json();\nconsole.log(response.status, data);`;
  }, [activeEndpoint, fullTargetUrl, requiresAuth, testApiKey, requestBody]);

  const phpSnippet = useMemo(() => {
    if (!activeEndpoint) return '';
    const headers = [`'Accept' => 'application/json'`];
    if (requiresAuth) {
      headers.push(`'X-API-Key' => '${testApiKey.trim() || 'SUA_CHAVE_API'}'`);
    }
    const hasBody = ['post', 'put', 'patch'].includes(activeEndpoint.method) && requestBody.trim();
    return `$response = Http::withHeaders([\n    ${headers.join(",\n    ")},\n])->${activeEndpoint.method}('${fullTargetUrl}'${hasBody ? `, json_decode('${requestBody.replace(/'/g, "\\'")}', true)` : ''});\n\n$data = $response->json();`;
  }, [activeEndpoint, fullTargetUrl, requiresAuth, testApiKey, requestBody]);

  const copyText = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      toast({ title: 'Copiado', description: `${label} copiado.` });
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      toast({ title: 'Não foi possível copiar', variant: 'destructive' });
    }
  };

  const downloadSpec = () => {
    if (!spec) return;
    const blob = new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'openapi-eadcontrol.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const runRequest = async (overridePath?: string, overrideMethod?: OpenApiMethod) => {
    const method = overrideMethod ?? activeEndpoint?.method;
    const targetPath = overridePath ?? resolvedPath;
    if (!method || !targetPath) return;

    if (!overridePath && /\{[^}]+\}/.test(targetPath)) {
      toast({
        title: 'Parâmetro obrigatório ausente',
        description: 'Preencha todos os parâmetros de rota antes de executar.',
        variant: 'destructive',
      });
      return;
    }

    setRunning(true);
    setResult(null);
    try {
      const res = await apiKeysService.executeExternalRequest({
        method,
        path: targetPath,
        apiKey: testApiKey,
        queryParams: overridePath ? undefined : queryParams,
        body: overridePath ? undefined : requestBody,
      });
      setResult(res);
    } catch (err: any) {
      toast({
        title: 'Erro ao executar requisição',
        description: err?.message || 'Verifique a conexão e a chave informada.',
        variant: 'destructive',
      });
    } finally {
      setRunning(false);
    }
  };

  const renderParamInput = (param: OpenApiParameter) => {
    const isPath = param.in === 'path';
    const values = isPath ? pathParams : queryParams;
    const setter = isPath ? setPathParams : setQueryParams;
    return (
      <div key={`${param.in}-${param.name}`} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center py-2 border-b last:border-b-0">
        <div className="md:col-span-4">
          <div className="flex items-center gap-1.5">
            <code className="text-xs font-mono font-semibold">{param.name}</code>
            {param.required && <Badge variant="outline" className="text-[10px]">obrigatório</Badge>}
            <Badge variant="secondary" className="text-[10px]">{param.in}</Badge>
          </div>
          {param.description && (
            <p className="text-[11px] text-muted-foreground mt-0.5">{param.description}</p>
          )}
        </div>
        <div className="md:col-span-8">
          <Input
            value={values[param.name] ?? ''}
            onChange={(e) => setter((prev) => ({ ...prev, [param.name]: e.target.value }))}
            placeholder={`Valor para ${param.name}`}
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="container-fluid py-8 px-4 md:px-8 space-y-6 animate-in fade-in duration-300">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-primary/10 rounded-xl text-primary">
              <BookOpen className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Documentação da API</h1>
              <p className="text-sm text-muted-foreground">
                {spec?.info?.title || 'Especificação OpenAPI 3.1.0 dinâmica com playground interativo.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Badge variant="outline" className="font-mono text-xs py-1 px-2.5 gap-2">
              <span>{baseUrl}</span>
              <button
                type="button"
                onClick={() => copyText(baseUrl, 'base', 'Base URL')}
                className="hover:text-primary"
              >
                {copiedId === 'base' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </Badge>
            <Badge variant="secondary" className="text-xs">
              OpenAPI {spec?.openapi ?? '3.1.0'} · v{spec?.info?.version ?? '1.0.0'}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={downloadSpec} disabled={!spec} className="gap-2">
            <Download className="h-4 w-4" />
            Baixar OpenAPI JSON
          </Button>
          <Button variant="outline" size="sm" asChild className="gap-2">
            <a href={specUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" />
              Abrir Spec
            </a>
          </Button>
          <Button variant="outline" size="sm" asChild className="gap-2">
            <a href={standaloneUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" />
              Página Pública
            </a>
          </Button>
          <Button size="sm" asChild className="gap-2">
            <Link to="/admin/settings/api-keys">
              <KeyRound className="h-4 w-4" />
              Gerenciar Chaves
            </Link>
          </Button>
        </div>
      </div>

      {/* Barra de chave para teste ao vivo */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-medium shrink-0">
            <KeyRound className="h-4 w-4 text-primary" />
            <span>Chave de API para teste:</span>
          </div>
          <div className="relative flex-1">
            <Input
              type={showKey ? 'text' : 'password'}
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
              placeholder="Cole sua chave ead_live_... (mantida apenas em memória nesta aba)"
              className="pr-10 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={running || !testApiKey.trim()}
            onClick={() => {
              setSelectedId('GET /external/me');
              runRequest('/external/me', 'get');
            }}
            className="gap-2 shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            Testar Conexão (/external/me)
          </Button>
        </CardContent>
      </Card>

      {isLoading ? (
        <Card>
          <CardContent className="p-12 text-center text-muted-foreground">
            Carregando especificação OpenAPI…
          </CardContent>
        </Card>
      ) : error ? (
        <Card className="border-destructive/40">
          <CardContent className="p-8 text-center text-destructive">
            Não foi possível carregar a especificação OpenAPI ({(error as Error).message}).
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Lista lateral */}
          <Card className="lg:col-span-4 lg:sticky lg:top-4">
            <CardHeader className="pb-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar endpoints..."
                  className="pl-9 h-9 text-sm"
                />
              </div>
            </CardHeader>
            <CardContent className="max-h-[70vh] overflow-y-auto space-y-4 pt-0">
              {Object.entries(groupedEndpoints).map(([tag, group]) => (
                <div key={tag} className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-2 pt-2">
                    {tag}
                  </p>
                  {group.map((ep) => {
                    const active = ep.id === selectedId;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => setSelectedId(ep.id)}
                        className={cn(
                          'w-full text-left px-2.5 py-2 rounded-lg transition-colors flex flex-col gap-0.5',
                          active
                            ? 'bg-primary/10 text-primary'
                            : 'hover:bg-muted/60 text-foreground'
                        )}
                      >
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className={cn('text-[10px] font-bold uppercase px-1.5 py-0', methodBadgeClass(ep.method))}
                          >
                            {ep.method}
                          </Badge>
                          <span className="font-mono text-xs truncate">{ep.path}</span>
                        </div>
                        <span className="text-[11px] text-muted-foreground truncate">
                          {ep.operation.summary}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {Object.keys(groupedEndpoints).length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-6">
                  Nenhum endpoint corresponde ao filtro.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Painel de detalhes */}
          <div className="lg:col-span-8 space-y-6 min-w-0">
            {activeEndpoint ? (
              <>
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <Badge
                        variant="outline"
                        className={cn('uppercase font-bold text-xs', methodBadgeClass(activeEndpoint.method))}
                      >
                        {activeEndpoint.method}
                      </Badge>
                      <code className="text-sm font-mono bg-muted px-2.5 py-1 rounded">
                        {activeEndpoint.path}
                      </code>
                      <Badge variant="outline" className="ml-auto gap-1 text-xs">
                        {requiresAuth ? (
                          <>
                            <Lock className="h-3 w-3" />
                            Escopo: <span className="font-mono">{activeEndpoint.operation['x-scope']}</span>
                          </>
                        ) : (
                          <>
                            <Unlock className="h-3 w-3 text-emerald-500" />
                            Público
                          </>
                        )}
                      </Badge>
                    </div>
                    <CardTitle className="text-xl">{activeEndpoint.operation.summary}</CardTitle>
                    {activeEndpoint.operation.description && (
                      <CardDescription>{activeEndpoint.operation.description}</CardDescription>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {/* Parâmetros */}
                    {(pathParameters.length > 0 || queryParameters.length > 0) && (
                      <div className="space-y-2">
                        <h3 className="text-sm font-semibold">Parâmetros</h3>
                        <div className="rounded-lg border px-3">
                          {pathParameters.map(renderParamInput)}
                          {queryParameters.map(renderParamInput)}
                        </div>
                      </div>
                    )}

                    {/* Body */}
                    {['post', 'put', 'patch'].includes(activeEndpoint.method) && (
                      <div className="space-y-2">
                        <Label htmlFor="try-body" className="text-sm font-semibold">
                          Corpo da Requisição (JSON)
                        </Label>
                        <Textarea
                          id="try-body"
                          rows={8}
                          value={requestBody}
                          onChange={(e) => setRequestBody(e.target.value)}
                          className="font-mono text-xs"
                        />
                      </div>
                    )}

                    {/* Executar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <code className="text-[11px] font-mono text-muted-foreground break-all">
                        {fullTargetUrl}
                      </code>
                      <Button onClick={() => runRequest()} disabled={running} className="gap-2">
                        <Play className="h-4 w-4" />
                        {running ? 'Executando…' : 'Testar Endpoint'}
                      </Button>
                    </div>

                    {/* Resposta ao vivo */}
                    {result && (
                      <div className="space-y-2 rounded-lg border p-3 bg-muted/20">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Badge
                            className={
                              result.status >= 200 && result.status < 300
                                ? 'bg-emerald-600 text-white'
                                : result.status >= 400
                                  ? 'bg-red-600 text-white'
                                  : 'bg-amber-600 text-white'
                            }
                          >
                            HTTP {result.status} {result.statusText}
                          </Badge>
                          <span className="text-muted-foreground">{result.durationMs} ms</span>
                          {result.headers['x-ratelimit-limit'] && (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              RateLimit: {result.headers['x-ratelimit-remaining'] ?? '?'} /{' '}
                              {result.headers['x-ratelimit-limit']}
                            </Badge>
                          )}
                        </div>
                        <pre className="rounded-md bg-zinc-950 text-zinc-100 p-3 text-xs overflow-auto max-h-96 font-mono">
                          {typeof result.body === 'string'
                            ? result.body
                            : JSON.stringify(result.body, null, 2)}
                        </pre>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Exemplos de Código */}
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Exemplos de Código</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Tabs defaultValue="curl">
                      <TabsList>
                        <TabsTrigger value="curl">cURL</TabsTrigger>
                        <TabsTrigger value="js">JavaScript</TabsTrigger>
                        <TabsTrigger value="php">PHP (Laravel)</TabsTrigger>
                      </TabsList>
                      {[
                        { key: 'curl', label: 'cURL', code: curlSnippet },
                        { key: 'js', label: 'JavaScript', code: jsSnippet },
                        { key: 'php', label: 'PHP', code: phpSnippet },
                      ].map((tab) => (
                        <TabsContent key={tab.key} value={tab.key} className="relative mt-3 min-w-0">
                          <pre className="w-full max-w-full rounded-lg bg-zinc-950 text-zinc-100 p-4 pr-12 text-xs overflow-x-auto font-mono">
                            {tab.code}
                          </pre>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute top-2 right-2 h-7 w-7 text-zinc-300 hover:text-white hover:bg-zinc-800"
                            onClick={() => copyText(tab.code, tab.key, tab.label)}
                          >
                            {copiedId === tab.key ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </TabsContent>
                      ))}
                    </Tabs>
                  </CardContent>
                </Card>

                {/* Respostas documentadas */}
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Respostas Documentadas</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {Object.entries(activeEndpoint.operation.responses ?? {}).map(([code, resp]) => {
                      const ex = resp.content?.['application/json']?.example;
                      return (
                        <div key={code} className="rounded-lg border p-3 space-y-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="font-mono text-xs">
                              {code}
                            </Badge>
                            <span className="text-sm">{resp.description}</span>
                          </div>
                          {ex !== undefined && (
                            <pre className="rounded-md bg-zinc-950 text-zinc-100 p-3 text-xs overflow-x-auto font-mono">
                              {JSON.stringify(ex, null, 2)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              </>
            ) : (
              <Card>
                <CardContent className="p-12 text-center text-muted-foreground">
                  Selecione um endpoint na lista lateral.
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
