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
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Save,
  Zap,
  Youtube,
  FileText,
  Upload
} from 'lucide-react';
import { integrationsService } from '@/services/integrationsService';
import { useCreateApiCredential, useUpdateApiCredential } from '@/hooks/apiCredentials';
import { useToast } from '@/hooks/use-toast';
import { ApiCredential } from '@/types';

interface YouTubeConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCredential?: ApiCredential | null;
  onSaved?: () => void;
}

export const YouTubeConfigDialog: React.FC<YouTubeConfigDialogProps> = ({
  open,
  onOpenChange,
  initialCredential,
  onSaved,
}) => {
  const { toast } = useToast();
  const createMutation = useCreateApiCredential();
  const updateMutation = useUpdateApiCredential();

  const [cookies, setCookies] = useState('');
  const [active, setActive] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    details?: any;
  } | null>(null);

  useEffect(() => {
    if (open) {
      if (initialCredential?.config?.cookies) {
        setCookies(initialCredential.config.cookies);
      } else {
        setCookies('');
      }
      setActive(initialCredential?.active ?? true);
      setTestResult(null);
    }
  }, [open, initialCredential]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result || '');
      setCookies(content);
      toast({
        title: 'Arquivo carregado',
        description: `Arquivo ${file.name} carregado com sucesso (${content.length} caracteres).`,
      });
    };
    reader.readAsText(file);
  };

  const handleTestConnection = async () => {
    if (!cookies.trim()) {
      toast({
        title: 'Atenção',
        description: 'Faça upload ou cole o conteúdo dos cookies para testar.',
        variant: 'destructive',
      });
      return;
    }

    setTesting(true);
    setTestResult(null);

    try {
      const res = await integrationsService.testConnection('youtube', {
        cookies: cookies.trim(),
      });

      setTestResult({
        success: res.success,
        message: res.message,
        details: res.details,
      });

      if (res.success) {
        toast({
          title: 'Sessão Validada!',
          description: res.message,
        });
      } else {
        toast({
          title: 'Falha na Validação',
          description: res.message,
          variant: 'destructive',
        });
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Erro ao validar conexão com o YouTube';
      setTestResult({
        success: false,
        message: msg,
      });
      toast({
        title: 'Erro de Validação',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!cookies.trim()) {
      toast({
        title: 'Erro',
        description: 'Os cookies do YouTube são obrigatórios.',
        variant: 'destructive',
      });
      return;
    }

    const payload = {
      name: 'YouTube (Sessão para Migração)',
      slug: 'youtube',
      type: 'video',
      active,
      config: {
        cookies: cookies.trim(),
        updated_at: new Date().toISOString(),
      },
    };

    try {
      if (initialCredential?.id) {
        await updateMutation.mutateAsync({
          id: initialCredential.id,
          data: payload,
        });
      } else {
        await createMutation.mutateAsync(payload);
      }

      toast({
        title: 'Integração Salva',
        description: 'Cookies do YouTube salvos e prontos para uso nas migrações para o R2!',
      });

      onOpenChange(false);
      onSaved?.();
    } catch (err: any) {
      toast({
        title: 'Erro ao Salvar',
        description: err.response?.data?.message || err.message || 'Não foi possível salvar as credenciais.',
        variant: 'destructive',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2.5 bg-red-600/10 text-red-600 rounded-xl">
              <Youtube className="w-6 h-6" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold flex items-center gap-2">
                YouTube — Sessão & Cookies
                <span className="text-xs font-normal px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-400 border border-red-200">
                  Grupo 1 Master
                </span>
              </DialogTitle>
              <DialogDescription className="text-xs">
                Permite ao servidor baixar vídeos de cursos diretamente para o Cloudflare R2 utilizando sua sessão autenticada.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Instruções passo a passo */}
          <div className="rounded-xl border border-red-200/80 bg-red-50/40 dark:bg-red-950/20 p-4 space-y-2 text-xs text-muted-foreground">
            <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
              <FileText className="w-4 h-4 text-red-600" />
              Como obter o arquivo de cookies:
            </div>
            <ol className="list-decimal list-inside space-y-1 pl-1">
              <li>No seu navegador (Chrome, Edge ou Firefox), instale a extensão <strong>Get cookies.txt LOCALLY</strong>.</li>
              <li>Acesse o <a href="https://www.youtube.com" target="_blank" rel="noreferrer" className="text-red-600 underline font-medium inline-flex items-center gap-0.5">YouTube.com <ExternalLink className="w-3 h-3" /></a> logado na sua conta normal.</li>
              <li>Abra a extensão e clique em <strong>Export</strong> para baixar o arquivo <code>cookies.txt</code>.</li>
              <li>Envie o arquivo abaixo ou cole o seu conteúdo.</li>
            </ol>
          </div>

          {/* Upload de arquivo ou colar texto */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold">Arquivo / Conteúdo do Cookies.txt</Label>
              <div>
                <input
                  type="file"
                  id="cookie-file-upload"
                  accept=".txt"
                  className="hidden"
                  onChange={handleFileUpload}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => document.getElementById('cookie-file-upload')?.click()}
                  className="gap-1.5 h-8 text-xs border-dashed"
                >
                  <Upload className="w-3.5 h-3.5 text-primary" />
                  Carregar arquivo .txt
                </Button>
              </div>
            </div>

            <Textarea
              rows={8}
              placeholder="# Netscape HTTP Cookie File&#10;.youtube.com&#9;TRUE&#9;/&#9;TRUE&#9;...&#10;Cole aqui o conteúdo do seu cookies.txt..."
              value={cookies}
              onChange={(e) => setCookies(e.target.value)}
              className="font-mono text-xs leading-relaxed resize-y bg-muted/30"
            />
            {cookies && (
              <p className="text-[11px] text-muted-foreground text-right">
                {cookies.split('\n').length} linhas carregadas ({Math.round(cookies.length / 1024)} KB)
              </p>
            )}
          </div>

          {/* Ativo */}
          <div className="flex items-center justify-between rounded-lg border p-3 bg-card">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">Habilitar migrações do YouTube</Label>
              <p className="text-xs text-muted-foreground">
                Define se o sistema pode utilizar essa sessão para baixar e migrar vídeos para o R2.
              </p>
            </div>
            <Switch checked={active} onCheckedChange={setActive} />
          </div>

          {/* Feedback do Teste */}
          {testResult && (
            <div
              className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                testResult.success
                  ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-destructive/10 border-destructive/20 text-destructive'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                {testResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-destructive shrink-0" />
                )}
                <span>{testResult.success ? 'Conexão Bem-sucedida' : 'Erro no Teste'}</span>
              </div>
              <p className="leading-relaxed">{testResult.message}</p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t">
          <Button
            type="button"
            variant="outline"
            onClick={handleTestConnection}
            disabled={testing || !cookies.trim()}
            className="gap-2"
          >
            {testing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Testando sessão...
              </>
            ) : (
              <>
                <Zap className="w-4 h-4 text-red-600" />
                Testar Sessão
              </>
            )}
          </Button>

          <Button
            type="button"
            onClick={handleSave}
            disabled={createMutation.isPending || updateMutation.isPending || !cookies.trim()}
            className="gap-2 bg-red-600 hover:bg-red-700 text-white"
          >
            {createMutation.isPending || updateMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Salvando...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Salvar Cookies
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
