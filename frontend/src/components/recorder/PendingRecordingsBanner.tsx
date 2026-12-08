import { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import {
  discardPendingRecording,
  formatRecorderBytes,
  formatRecorderDuration,
  listRecoverableRecordings,
  recoverPendingRecording,
  type RecoverableRecording,
} from '@/services/recordingService';
import type { MediaFile } from '@/types/media';

interface PendingRecordingsBannerProps {
  refreshKey?: number;
  onRecovered?: (mediaFile: MediaFile) => void;
}

export function PendingRecordingsBanner({ refreshKey = 0, onRecovered }: PendingRecordingsBannerProps) {
  const { toast } = useToast();
  const [items, setItems] = useState<RecoverableRecording[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(null);

  const loadPending = useCallback(async () => {
    const list = await listRecoverableRecordings().catch(() => []);
    setItems(list);
  }, []);

  useEffect(() => {
    void loadPending();
  }, [loadPending, refreshKey]);

  if (items.length === 0) {
    return null;
  }

  const handleRecover = async (item: RecoverableRecording) => {
    setBusyKey(item.key);
    setProgress({ percent: 5, label: 'Preparando recuperação...' });

    try {
      const res = await recoverPendingRecording(item, (percent, label) => {
        setProgress({ percent, label });
      });

      toast({
        title: 'Gravação recuperada!',
        description: `"${res.mediaFile.original_name}" foi finalizada e enviada para processamento HLS.`,
      });

      setItems((prev) => prev.filter((x) => x.key !== item.key));
      onRecovered?.(res.mediaFile);
    } catch (err: any) {
      toast({
        title: 'Falha ao recuperar gravação',
        description: err?.response?.data?.message || err?.message || 'Tente novamente em instantes.',
        variant: 'destructive',
      });
    } finally {
      setBusyKey(null);
      setProgress(null);
    }
  };

  const handleDiscard = async (item: RecoverableRecording) => {
    setBusyKey(item.key);
    try {
      await discardPendingRecording(item);
      setItems((prev) => prev.filter((x) => x.key !== item.key));
      toast({ title: 'Gravação pendente descartada.' });
    } catch {
      toast({ title: 'Erro ao descartar gravação pendente.', variant: 'destructive' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/25 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="flex-1">
          <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
            {items.length === 1
              ? 'Gravação interrompida encontrada'
              : `${items.length} gravações interrompidas encontradas`}
          </p>
          <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
            Partes desta gravação ficaram salvas com segurança. Você pode retomá-la e finalizar agora ou descartar.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {items.map((item) => {
          const isBusy = busyKey === item.key;
          return (
            <div
              key={item.key}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-500/20 bg-background/80 p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium truncate">{item.originalName}</p>
                <p className="text-xs text-muted-foreground">
                  Duração estimada: {formatRecorderDuration(item.durationSeconds)} • Nuvem:{' '}
                  {formatRecorderBytes(item.uploadedBytes)}
                  {item.localPendingBytes > 0 &&
                    ` • Pendente local: ${formatRecorderBytes(item.localPendingBytes)}`}
                </p>
                {isBusy && progress && (
                  <div className="pt-1.5 space-y-1">
                    <Progress value={progress.percent} className="h-1.5" />
                    <p className="text-[11px] text-muted-foreground">{progress.label}</p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleRecover(item)}
                  disabled={Boolean(busyKey)}
                  className="h-8 text-xs"
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Recuperar e finalizar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => handleDiscard(item)}
                  disabled={Boolean(busyKey)}
                  className="h-8 text-xs text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                  Descartar
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
