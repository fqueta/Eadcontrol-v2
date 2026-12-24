import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Eye,
  EyeOff,
  Loader2,
  Save,
  Zap,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Bot,
  Sparkles,
} from 'lucide-react';
import { integrationsService } from '@/services/integrationsService';
import { useCreateApiCredential, useUpdateApiCredential } from '@/hooks/apiCredentials';
import { useToast } from '@/hooks/use-toast';
import { ApiCredential } from '@/types';

export type AiProviderSlug = 'gemini' | 'deepseek' | 'openai';

const PROVIDERS: Array<{
  slug: AiProviderSlug;
  tabLabel: string;
  name: string;
  bannerTitle: string;
  bannerDesc: string;
  portalUrl: string;
  portalBtnLabel: string;
  keyLabel: string;
  keyPlaceholder: string;
  saveLabel: string;
  defaultModel: string;
  suggestedModels: string[];
}> = [
  {
    slug: 'gemini',
    tabLabel: 'Google Gemini (Recomendado)',
    name: 'Google Gemini',
    bannerTitle: 'Google Gemini API Gratuita',
    bannerDesc:
      'Oferece cota gratuita no Google AI Studio com velocidade ultra-rápida e excelente precisão em português para moderação e respostas automáticas.',
    portalUrl: 'https://aistudio.google.com/app/apikey',
    portalBtnLabel: 'Gerar Chave Grátis',
    keyLabel: 'API Key do Google Gemini',
    keyPlaceholder: 'AIzaSy...',
    saveLabel: 'Salvar Gemini',
    defaultModel: 'gemini-3.6-flash',
    suggestedModels: [
      'gemini-3.6-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ],
  },
  {
    slug: 'deepseek',
    tabLabel: 'DeepSeek',
    name: 'DeepSeek',
    bannerTitle: 'DeepSeek API (Alto Desempenho & Baixo Custo)',
    bannerDesc:
      'Excelente custo-benefício para triagem em volume, classificação de comentários e atendimento automatizado.',
    portalUrl: 'https://platform.deepseek.com/api_keys',
    portalBtnLabel: 'Gerar Chave',
    keyLabel: 'API Key do DeepSeek',
    keyPlaceholder: 'sk-...',
    saveLabel: 'Salvar DeepSeek',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    slug: 'openai',
    tabLabel: 'OpenAI',
    name: 'OpenAI',
    bannerTitle: 'OpenAI API (GPT-4o / GPT-4.1)',
    bannerDesc:
      'Modelos GPT da OpenAI amplamente utilizados para agentes inteligentes, embeddings (RAG) e moderação de conteúdo.',
    portalUrl: 'https://platform.openai.com/api-keys',
    portalBtnLabel: 'Gerar Chave',
    keyLabel: 'API Key da OpenAI',
    keyPlaceholder: 'sk-proj-...',
    saveLabel: 'Salvar OpenAI',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  },
];

function maskKey(raw?: string): string {
  if (!raw || raw.length < 8) return '';
  return `${raw.slice(0, 6)}••••••••••${raw.slice(-4)}`;
}

interface AiProviderConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  credentials: Partial<Record<AiProviderSlug, ApiCredential | undefined>>;
  onSaved?: () => void;
}

export const AiProviderConfigDialog: React.FC<AiProviderConfigDialogProps> = ({
  open,
  onOpenChange,
  credentials,
  onSaved,
}) => {
  const { toast } = useToast();
  const createMutation = useCreateApiCredential();
  const updateMutation = useUpdateApiCredential();

  const [activeTab, setActiveTab] = useState<AiProviderSlug>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState('gemini-2.5-flash');
  const [active, setActive] = useState(true);
  const [showSecret, setShowSecret] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const currentMeta = PROVIDERS.find((p) => p.slug === activeTab) || PROVIDERS[0];
  const currentCredential = credentials[activeTab];
  const savedApiKey = (currentCredential?.config as any)?.api_key || '';
  const maskedSavedKey = maskKey(savedApiKey);

  const anyActive = PROVIDERS.some((p) => credentials[p.slug]?.active);

  useEffect(() => {
    if (!open) return;
    setShowSecret(false);
    setApiKey('');
    setTestResult(null);
    const existingModel =
      (currentCredential?.config as any)?.default_model ||
      (currentCredential as any)?.meta?.find?.((m: any) => m.key === 'default_model')?.value ||
      currentMeta.defaultModel;
    setDefaultModel(existingModel || currentMeta.defaultModel);
    setActive(currentCredential ? currentCredential.active !== false : true);
  }, [open, activeTab, currentCredential?.id]);

  const handleTestConnection = async () => {
    if (!apiKey.trim() && !currentCredential) {
      toast({
        title: 'Chave de API não informada',
        description: `Cole a chave de API do ${currentMeta.name} para testar a conexão.`,
        variant: 'destructive',
      });
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const payload: Record<string, any> = {
        default_model: defaultModel.trim() || currentMeta.defaultModel,
      };
      if (apiKey.trim()) {
        payload.api_key = apiKey.trim();
      }
      const res = await integrationsService.testIntegration(currentMeta.slug, payload);
      setTestResult(res);
      toast({
        title: res.success ? 'Conexão bem-sucedida' : 'Falha na conexão',
        description: res.message,
        variant: res.success ? 'default' : 'destructive',
      });
    } catch (e: any) {
      const msg = String(
        e?.response?.data?.message ||
          e?.body?.message ||
          e?.message ||
          'Erro ao testar conexão com o provedor.'
      );
      setTestResult({ success: false, message: msg });
      toast({ title: 'Erro ao testar', description: msg, variant: 'destructive' });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    if (!apiKey.trim() && !currentCredential) {
      toast({
        title: 'Chave de API obrigatória',
        description: `Informe a chave de API do ${currentMeta.name}.`,
        variant: 'destructive',
      });
      return;
    }

    setIsSaving(true);
    try {
      const existingConfig = (currentCredential?.config as Record<string, any>) || {};
      const nextConfig: Record<string, any> = {
        ...existingConfig,
        default_model: defaultModel.trim() || currentMeta.defaultModel,
      };
      if (apiKey.trim()) {
        nextConfig.api_key = apiKey.trim();
      }

      const payload: any = {
        name: currentMeta.name,
        slug: currentMeta.slug,
        active,
        config: nextConfig,
      };

      if (currentCredential?.id) {
        await updateMutation.mutateAsync({ id: currentCredential.id, data: payload });
      } else {
        await createMutation.mutateAsync(payload);
      }

      toast({
        title: `${currentMeta.name} salvo`,
        description: 'Credencial de IA atualizada com sucesso.',
      });
      setApiKey('');
      onSaved?.();
    } catch (e: any) {
      toast({
        title: 'Erro ao salvar',
        description: String(e?.message || 'Não foi possível salvar a credencial.'),
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px]">
        <DialogHeader className="pb-2 border-b">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-violet-100 dark:bg-violet-950/60 text-violet-600 flex items-center justify-center shrink-0">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <DialogTitle className="text-lg font-black tracking-tight">
                  Inteligência Artificial (IA)
                </DialogTitle>
                <Badge variant="secondary" className="text-[10px] font-bold">
                  Inteligência Artificial
                </Badge>
                {anyActive && (
                  <Badge className="bg-emerald-500/15 text-emerald-700 border-none text-[10px] font-bold">
                    Ativo
                  </Badge>
                )}
              </div>
              <DialogDescription className="text-xs">
                Configuração individual dos provedores de IA para moderação de comentários e agentes desta escola.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as AiProviderSlug)}
          className="w-full pt-1"
        >
          <TabsList className="w-full justify-start bg-muted/50 p-1 rounded-xl h-auto flex-wrap">
            {PROVIDERS.map((p) => {
              const isConfigured = !!credentials[p.slug]?.active;
              return (
                <TabsTrigger
                  key={p.slug}
                  value={p.slug}
                  className="rounded-lg text-xs font-semibold gap-1.5 data-[state=active]:bg-background data-[state=active]:text-violet-700 data-[state=active]:shadow-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {p.tabLabel}
                  {isConfigured && (
                    <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" title="Configurado" />
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>

          {PROVIDERS.map((p) => (
            <TabsContent key={p.slug} value={p.slug} className="space-y-4 pt-3">
              {/* Banner informativo + Botão Gerar Chave */}
              <div className="rounded-xl border border-violet-100 dark:border-violet-900/50 bg-violet-50/40 dark:bg-violet-950/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-foreground">{p.bannerTitle}</p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">{p.bannerDesc}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  asChild
                  className="shrink-0 gap-1.5 text-xs font-bold border-violet-200 text-violet-700 hover:bg-violet-100/60"
                >
                  <a href={p.portalUrl} target="_blank" rel="noopener noreferrer">
                    {p.portalBtnLabel}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </div>

              {/* Toggle ativo */}
              <div className="flex items-center justify-between rounded-xl border p-3 bg-muted/20">
                <div>
                  <Label className="font-bold text-xs">Ativar {p.name}</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Disponibiliza este provedor na moderação automática e nos agentes de IA.
                  </p>
                </div>
                <Switch checked={active} onCheckedChange={setActive} />
              </div>

              {/* API Key + Modelo lado a lado */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-7 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`ai_key_${p.slug}`} className="text-xs font-bold">
                      {p.keyLabel}
                    </Label>
                    {maskedSavedKey && (
                      <span className="text-[10px] font-mono text-muted-foreground">
                        Gravada: {maskedSavedKey}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id={`ai_key_${p.slug}`}
                      type={showSecret ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={
                        currentCredential
                          ? 'Deixe em branco para manter a chave atual'
                          : p.keyPlaceholder
                      }
                      className="pr-10 font-mono text-xs h-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret((s) => !s)}
                      className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
                    >
                      {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="md:col-span-5 space-y-1.5">
                  <Label htmlFor={`ai_model_${p.slug}`} className="text-xs font-bold">
                    Modelo {p.name}
                  </Label>
                  <Input
                    id={`ai_model_${p.slug}`}
                    value={defaultModel}
                    onChange={(e) => setDefaultModel(e.target.value)}
                    placeholder={p.defaultModel}
                    className="font-mono text-xs h-10"
                  />
                </div>
              </div>

              {/* Chips de modelos sugeridos */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground mr-1">Modelos sugeridos:</span>
                {p.suggestedModels.map((m) => {
                  const selected = defaultModel.trim() === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDefaultModel(m)}
                      className={`px-2 py-0.5 rounded-md border font-mono text-[11px] transition-colors ${
                        selected
                          ? 'bg-violet-100 dark:bg-violet-950/60 border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300 font-semibold'
                          : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground hover:bg-muted'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>

              {/* Resultado do teste */}
              {testResult && (
                <div
                  className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
                    testResult.success
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              {/* Ações da aba */}
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestConnection}
                  disabled={isTesting || isSaving}
                  className="gap-1.5 text-xs font-bold"
                >
                  {isTesting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Zap className="h-4 w-4 text-amber-500" />
                  )}
                  {isTesting ? 'Testando...' : 'Testar Conexão'}
                </Button>
                <Button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving || isTesting}
                  className="gap-1.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold"
                >
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {isSaving ? 'Salvando...' : p.saveLabel}
                </Button>
              </div>
            </TabsContent>
          ))}
        </Tabs>

        <DialogFooter className="pt-2 border-t">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
