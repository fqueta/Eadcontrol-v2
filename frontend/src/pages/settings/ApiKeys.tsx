import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Ban,
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Lock,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { apiKeysService } from '@/services/apiKeysService';
import type { ApiKeyItem, ApiKeyStatus } from '@/types/apiKeys';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';

type ExpirationPreset = 'never' | '30d' | '90d' | '1y' | 'custom';

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadge(status: ApiKeyStatus) {
  switch (status) {
    case 'active':
      return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/20">Ativa</Badge>;
    case 'inactive':
      return <Badge variant="secondary">Desativada</Badge>;
    case 'expired':
      return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/20">Expirada</Badge>;
    case 'revoked':
      return <Badge className="bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/20">Revogada</Badge>;
  }
}

function computeExpiresAt(preset: ExpirationPreset, customDate: string): string | null {
  if (preset === 'never') return null;
  if (preset === 'custom') {
    return customDate ? new Date(`${customDate}T23:59:59`).toISOString() : null;
  }
  const now = new Date();
  if (preset === '30d') now.setDate(now.getDate() + 30);
  if (preset === '90d') now.setDate(now.getDate() + 90);
  if (preset === '1y') now.setFullYear(now.getFullYear() + 1);
  return now.toISOString();
}

export default function ApiKeys() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const permissionId = Number(user?.permission_id ?? 0);
  const canManage = permissionId === 1 || permissionId === 2;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [copiedBaseUrl, setCopiedBaseUrl] = useState(false);

  // Modal Criar/Editar
  const [formOpen, setFormOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<ApiKeyItem | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [rateLimit, setRateLimit] = useState('60');
  const [expirationPreset, setExpirationPreset] = useState<ExpirationPreset>('90d');
  const [customExpiresAt, setCustomExpiresAt] = useState('');
  const [allowedIpsText, setAllowedIpsText] = useState('');

  // Modal de segredo exibido apenas uma vez
  const [secretModal, setSecretModal] = useState<{
    title: string;
    warning: string;
    plainKey: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  // Confirmações
  const [revokingKey, setRevokingKey] = useState<ApiKeyItem | null>(null);
  const [rotatingKey, setRotatingKey] = useState<ApiKeyItem | null>(null);
  const [deletingKey, setDeletingKey] = useState<ApiKeyItem | null>(null);

  const externalBaseUrl = apiKeysService.getExternalBaseUrl();

  const { data: listResponse, isLoading } = useQuery({
    queryKey: ['api-keys', search, statusFilter],
    queryFn: () =>
      apiKeysService.list({
        search: search.trim() || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        per_page: 100,
      }),
    enabled: canManage,
  });

  const { data: scopesResponse } = useQuery({
    queryKey: ['api-keys-scopes'],
    queryFn: () => apiKeysService.getScopes(),
    enabled: canManage,
  });

  const items = listResponse?.data ?? [];
  const summary = listResponse?.summary ?? {
    total: 0,
    active: 0,
    inactive: 0,
    expired: 0,
    revoked: 0,
    total_requests: 0,
  };

  const scopeGroups = useMemo(() => scopesResponse?.groups ?? {}, [scopesResponse]);
  const presets = useMemo(() => scopesResponse?.presets ?? [], [scopesResponse]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['api-keys'] });
  };

  const createMutation = useMutation({
    mutationFn: apiKeysService.create.bind(apiKeysService),
    onSuccess: (res) => {
      invalidate();
      setFormOpen(false);
      setSecretModal({
        title: 'Chave de API Criada',
        warning: res.warning,
        plainKey: res.plain_text_key,
      });
      setCopiedSecret(false);
      setCopiedCurl(false);
    },
    onError: (err: Error & { body?: any }) => {
      toast({
        title: 'Erro ao criar chave',
        description: err.body?.errors
          ? Object.values(err.body.errors).flat().join(' ')
          : err.message,
        variant: 'destructive',
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: any }) =>
      apiKeysService.update(id, payload),
    onSuccess: (res) => {
      invalidate();
      setFormOpen(false);
      setEditingKey(null);
      toast({ title: 'Atualizado', description: res.message });
    },
    onError: (err: Error & { body?: any }) => {
      toast({
        title: 'Erro ao atualizar chave',
        description: err.body?.errors
          ? Object.values(err.body.errors).flat().join(' ')
          : err.message,
        variant: 'destructive',
      });
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (id: number) => apiKeysService.rotate(id),
    onSuccess: (res) => {
      invalidate();
      setRotatingKey(null);
      setSecretModal({
        title: 'Chave de API Rotacionada',
        warning: res.warning,
        plainKey: res.plain_text_key,
      });
      setCopiedSecret(false);
      setCopiedCurl(false);
    },
    onError: (err: Error) => {
      toast({ title: 'Erro ao rotacionar chave', description: err.message, variant: 'destructive' });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: number) => apiKeysService.revoke(id),
    onSuccess: (res) => {
      invalidate();
      setRevokingKey(null);
      toast({ title: 'Chave revogada', description: res.message });
    },
    onError: (err: Error) => {
      toast({ title: 'Erro ao revogar chave', description: err.message, variant: 'destructive' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiKeysService.destroy(id),
    onSuccess: (res) => {
      invalidate();
      setDeletingKey(null);
      toast({ title: 'Chave excluída', description: res.message });
    },
    onError: (err: Error) => {
      toast({ title: 'Erro ao excluir chave', description: err.message, variant: 'destructive' });
    },
  });

  const openCreateModal = () => {
    setEditingKey(null);
    setName('');
    setDescription('');
    const readOnlyPreset = presets.find((p) => p.id === 'readonly');
    setSelectedScopes(readOnlyPreset?.scopes ?? ['courses:read']);
    setRateLimit('60');
    setExpirationPreset('90d');
    setCustomExpiresAt('');
    setAllowedIpsText('');
    setFormOpen(true);
  };

  const openEditModal = (item: ApiKeyItem) => {
    setEditingKey(item);
    setName(item.name);
    setDescription(item.description ?? '');
    setSelectedScopes(item.scopes);
    setRateLimit(String(item.rate_limit_per_minute || 60));
    if (!item.expires_at) {
      setExpirationPreset('never');
      setCustomExpiresAt('');
    } else {
      setExpirationPreset('custom');
      setCustomExpiresAt(item.expires_at.slice(0, 10));
    }
    setAllowedIpsText((item.allowed_ips ?? []).join('\n'));
    setFormOpen(true);
  };

  const toggleScope = (code: string) => {
    setSelectedScopes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSave = () => {
    if (!name.trim()) {
      toast({ title: 'Informe um nome para a chave.', variant: 'destructive' });
      return;
    }
    if (selectedScopes.length === 0) {
      toast({ title: 'Selecione ao menos um escopo.', variant: 'destructive' });
      return;
    }

    const allowedIps = allowedIpsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      scopes: selectedScopes,
      rate_limit_per_minute: Math.max(1, Math.min(600, Number(rateLimit) || 60)),
      allowed_ips: allowedIps.length > 0 ? allowedIps : null,
      expires_at: computeExpiresAt(expirationPreset, customExpiresAt),
    };

    if (editingKey) {
      updateMutation.mutate({ id: editingKey.id, payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const copyText = async (text: string, label: string, onDone?: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone?.(true);
      toast({ title: 'Copiado', description: `${label} copiado para a área de transferência.` });
      setTimeout(() => onDone?.(false), 2000);
    } catch {
      toast({ title: 'Não foi possível copiar', variant: 'destructive' });
    }
  };

  if (!canManage) {
    return (
      <div className="container-fluid py-16 px-4 md:px-8 max-w-4xl mx-auto">
        <Card className="border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 shadow-lg">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center mb-3">
              <ShieldAlert className="w-8 h-8 text-amber-600 dark:text-amber-400" />
            </div>
            <CardTitle className="text-2xl font-bold">Acesso Restrito a Administradores</CardTitle>
            <CardDescription className="text-base max-w-xl mx-auto mt-2">
              Apenas usuários dos grupos <strong>Master (1)</strong> ou <strong>Administrador (2)</strong> podem criar, rotacionar ou revogar chaves de API deste tenant.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-center pt-4">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-200/60 dark:bg-amber-900/60 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              Nível atual: Grupo {user?.permission_id ?? 'Não identificado'}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const curlSnippet = secretModal
    ? `curl -H "X-API-Key: ${secretModal.plainKey}" "${externalBaseUrl}/me"`
    : '';

  return (
    <div className="container-fluid py-8 px-4 md:px-8 space-y-6 animate-in fade-in duration-300">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-primary/10 rounded-xl text-primary">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Chaves de API</h1>
              <p className="text-sm text-muted-foreground">
                Gere chaves escopadas e seguras para sistemas externos integrarem com este tenant.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Badge variant="outline" className="font-mono text-xs py-1 px-2.5 gap-2">
              <span>{externalBaseUrl}</span>
              <button
                type="button"
                onClick={() => copyText(externalBaseUrl, 'URL base da API', setCopiedBaseUrl)}
                className="hover:text-primary transition-colors"
                title="Copiar URL base"
              >
                {copiedBaseUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild className="gap-2">
            <Link to="/admin/settings/api-docs">
              <BookOpen className="h-4 w-4" />
              Documentação da API
            </Link>
          </Button>
          <Button onClick={openCreateModal} className="gap-2 shadow-sm">
            <Plus className="h-4 w-4" />
            Nova Chave de API
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Total de Chaves</p>
              <p className="text-2xl font-bold">{summary.total}</p>
            </div>
            <KeyRound className="h-6 w-6 text-muted-foreground/60" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Ativas</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{summary.active}</p>
            </div>
            <ShieldCheck className="h-6 w-6 text-emerald-500/70" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Requisições Totais</p>
              <p className="text-2xl font-bold">{summary.total_requests.toLocaleString('pt-BR')}</p>
            </div>
            <Activity className="h-6 w-6 text-blue-500/70" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Revogadas / Expiradas</p>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                {summary.revoked + summary.expired}
              </p>
            </div>
            <Ban className="h-6 w-6 text-amber-500/70" />
          </CardContent>
        </Card>
      </div>

      {/* Filtros + Tabela */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, descrição ou prefixo..."
                className="pl-9"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[190px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os status</SelectItem>
                <SelectItem value="active">Ativas</SelectItem>
                <SelectItem value="inactive">Desativadas</SelectItem>
                <SelectItem value="expired">Expiradas</SelectItem>
                <SelectItem value="revoked">Revogadas</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Prefixo</TableHead>
                  <TableHead>Escopos</TableHead>
                  <TableHead>Limite/min</TableHead>
                  <TableHead>Último uso</TableHead>
                  <TableHead>Validade</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-10 text-muted-foreground">
                      Carregando chaves de API…
                    </TableCell>
                  </TableRow>
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-12">
                      <div className="space-y-2">
                        <p className="text-sm font-medium">Nenhuma chave de API encontrada.</p>
                        <p className="text-xs text-muted-foreground">
                          Clique em &ldquo;Nova Chave de API&rdquo; para integrar sistemas externos com segurança.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-medium">{item.name}</div>
                        {item.description && (
                          <div className="text-xs text-muted-foreground line-clamp-1 max-w-[260px]">
                            {item.description}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <code className="text-xs bg-muted px-2 py-1 rounded font-mono">
                          {item.masked_key}
                        </code>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {item.scopes.slice(0, 2).map((scope) => (
                            <Badge key={scope} variant="outline" className="text-[11px] font-mono">
                              {scope}
                            </Badge>
                          ))}
                          {item.scopes.length > 2 && (
                            <Badge variant="secondary" className="text-[11px]">
                              +{item.scopes.length - 2}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{item.rate_limit_per_minute} req/min</TableCell>
                      <TableCell>
                        <div className="text-xs">{formatDateTime(item.last_used_at)}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {item.usage_count.toLocaleString('pt-BR')} req
                          {item.last_used_ip ? ` · ${item.last_used_ip}` : ''}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {item.expires_at ? formatDateTime(item.expires_at) : 'Sem expiração'}
                      </TableCell>
                      <TableCell>{statusBadge(item.computed_status)}</TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Gerenciar</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {item.computed_status !== 'revoked' && (
                              <DropdownMenuItem onClick={() => openEditModal(item)} className="gap-2">
                                <Pencil className="h-4 w-4" />
                                Editar
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={() => setRotatingKey(item)} className="gap-2">
                              <RefreshCw className="h-4 w-4" />
                              Rotacionar chave
                            </DropdownMenuItem>
                            {item.computed_status !== 'revoked' && (
                              <DropdownMenuItem
                                onClick={() =>
                                  updateMutation.mutate({
                                    id: item.id,
                                    payload: { active: !item.active },
                                  })
                                }
                                className="gap-2"
                              >
                                <ShieldCheck className="h-4 w-4" />
                                {item.active ? 'Desativar' : 'Ativar'}
                              </DropdownMenuItem>
                            )}
                            {item.computed_status !== 'revoked' && (
                              <DropdownMenuItem
                                onClick={() => setRevokingKey(item)}
                                className="gap-2 text-amber-600 focus:text-amber-600"
                              >
                                <Ban className="h-4 w-4" />
                                Revogar
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => setDeletingKey(item)}
                              className="gap-2 text-destructive focus:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                              Excluir
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Dialog Criar/Editar */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="w-[95vw] max-w-2xl max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          <DialogHeader className="min-w-0">
            <DialogTitle>{editingKey ? 'Editar Chave de API' : 'Nova Chave de API'}</DialogTitle>
            <DialogDescription>
              Defina os escopos mínimos necessários, limite de requisições e restrições opcionais.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="api-key-name">Nome *</Label>
                <Input
                  id="api-key-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Integração CRM / n8n"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="api-key-rate">Limite por minuto (req/min)</Label>
                <Input
                  id="api-key-rate"
                  type="number"
                  min={1}
                  max={600}
                  value={rateLimit}
                  onChange={(e) => setRateLimit(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="api-key-desc">Descrição</Label>
              <Input
                id="api-key-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Onde e por quem esta chave será utilizada"
              />
            </div>

            {/* Escopos */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Escopos de Acesso *</Label>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => setSelectedScopes(preset.scopes)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(scopeGroups).map(([groupName, groupScopes]) => (
                  <div key={groupName} className="rounded-lg border p-3 space-y-2.5 bg-muted/20">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {groupName}
                    </p>
                    {groupScopes.map((scope) => (
                      <label
                        key={scope.code}
                        className="flex items-start gap-2.5 cursor-pointer text-sm"
                      >
                        <Checkbox
                          checked={selectedScopes.includes(scope.code)}
                          onCheckedChange={() => toggleScope(scope.code)}
                          className="mt-0.5"
                        />
                        <div className="leading-tight">
                          <div className="font-medium text-xs">{scope.label}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{scope.code}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Expiração</Label>
                <Select
                  value={expirationPreset}
                  onValueChange={(v) => setExpirationPreset(v as ExpirationPreset)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="never">Sem expiração</SelectItem>
                    <SelectItem value="30d">30 dias</SelectItem>
                    <SelectItem value="90d">90 dias</SelectItem>
                    <SelectItem value="1y">1 ano</SelectItem>
                    <SelectItem value="custom">Data personalizada</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {expirationPreset === 'custom' && (
                <div className="space-y-2">
                  <Label htmlFor="api-key-expires">Data de expiração</Label>
                  <Input
                    id="api-key-expires"
                    type="date"
                    value={customExpiresAt}
                    onChange={(e) => setCustomExpiresAt(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="api-key-ips">IPs / CIDRs permitidos (opcional)</Label>
              <Textarea
                id="api-key-ips"
                rows={3}
                value={allowedIpsText}
                onChange={(e) => setAllowedIpsText(e.target.value)}
                placeholder={'Um IP ou CIDR por linha. Ex.:\n177.20.10.5\n10.0.0.0/24'}
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Deixe em branco para permitir requisições de qualquer endereço IP.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSave}
              disabled={createMutation.isPending || updateMutation.isPending}
            >
              {editingKey ? 'Salvar alterações' : 'Gerar chave'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de exibição única do segredo */}
      <Dialog open={Boolean(secretModal)} onOpenChange={(open) => !open && setSecretModal(null)}>
        <DialogContent className="w-[95vw] max-w-2xl overflow-hidden grid-cols-[minmax(0,1fr)]">
          <DialogHeader className="min-w-0">
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />
              <span className="truncate">{secretModal?.title}</span>
            </DialogTitle>
            <DialogDescription>{secretModal?.warning}</DialogDescription>
          </DialogHeader>

          {secretModal && (
            <div className="space-y-4 min-w-0">
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                Armazene esta chave em um cofre de segredos ou variável de ambiente. Após fechar esta janela, ela não poderá ser recuperada.
              </div>

              <div className="space-y-1.5 min-w-0">
                <Label>Sua chave de API</Label>
                <div className="flex items-center gap-2 min-w-0">
                  <Input
                    readOnly
                    value={secretModal.plainKey}
                    className="font-mono text-xs min-w-0 flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    onClick={() => copyText(secretModal.plainKey, 'Chave de API', setCopiedSecret)}
                  >
                    {copiedSecret ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5 min-w-0">
                <Label className="flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5 shrink-0" />
                  Teste rápido com cURL
                </Label>
                <div className="relative min-w-0">
                  <pre className="w-full max-w-full rounded-lg bg-zinc-950 text-zinc-100 p-3 pr-12 text-xs overflow-x-auto whitespace-pre-wrap break-all font-mono">
                    {curlSnippet}
                  </pre>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute top-1.5 right-1.5 h-7 w-7 text-zinc-300 hover:text-white hover:bg-zinc-800"
                    onClick={() => copyText(curlSnippet, 'Comando cURL', setCopiedCurl)}
                  >
                    {copiedCurl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const key = secretModal?.plainKey;
                setSecretModal(null);
                if (key) {
                  navigate('/admin/settings/api-docs', { state: { testApiKey: key } });
                }
              }}
              className="gap-2"
            >
              <BookOpen className="h-4 w-4" />
              Testar na Documentação
            </Button>
            <Button type="button" onClick={() => setSecretModal(null)}>
              Já copiei, fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmação de Rotação */}
      <AlertDialog open={Boolean(rotatingKey)} onOpenChange={(o) => !o && setRotatingKey(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotacionar chave &ldquo;{rotatingKey?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              Um novo segredo será gerado e a chave atual deixará de funcionar imediatamente. Sistemas que usam o valor antigo precisarão ser atualizados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => rotatingKey && rotateMutation.mutate(rotatingKey.id)}
            >
              Rotacionar agora
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmação de Revogação */}
      <AlertDialog open={Boolean(revokingKey)} onOpenChange={(o) => !o && setRevokingKey(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revogar chave &ldquo;{revokingKey?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              A chave será bloqueada imediatamente e não poderá ser reativada sem uma nova rotação.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 hover:bg-amber-700"
              onClick={() => revokingKey && revokeMutation.mutate(revokingKey.id)}
            >
              Revogar chave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmação de Exclusão */}
      <AlertDialog open={Boolean(deletingKey)} onOpenChange={(o) => !o && setDeletingKey(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir chave &ldquo;{deletingKey?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação remove definitivamente a chave e o histórico de uso. Qualquer integração usando esta chave perderá acesso imediatamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deletingKey && deleteMutation.mutate(deletingKey.id)}
            >
              Excluir definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
