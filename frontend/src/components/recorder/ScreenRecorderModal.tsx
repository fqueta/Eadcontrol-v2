import { useEffect, useRef, useState, useCallback } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  MonitorSmartphone,
  Pause,
  PictureInPicture2,
  Play,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Video,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { RecordingEngine } from '@/lib/recorder/recordingEngine';
import { isDocumentPipSupported, openFloatingPipControls, type FloatingPipHandle } from '@/lib/recorder/pipControls';
import type {
  CameraBubblePosition,
  CameraBubbleSize,
  EngineSnapshot,
  RecorderContextResponse,
  RecordingMode,
  RecordingQuality,
} from '@/lib/recorder/types';
import {
  formatRecorderBytes,
  formatRecorderDuration,
  recordingApiClient,
} from '@/services/recordingService';
import type { MediaFile } from '@/types/media';

export interface ScreenRecorderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId?: number;
  defaultTitle?: string;
  contextMode?: 'library' | 'activity';
  onCompleted?: (mediaFile: MediaFile) => void;
}

function buildDefaultTitle(prefix?: string): string {
  if (prefix && prefix.trim()) return prefix.trim();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Aula ${pad(now.getDate())}/${pad(now.getMonth() + 1)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function ScreenRecorderModal({
  open,
  onOpenChange,
  activityId,
  defaultTitle,
  contextMode = 'library',
  onCompleted,
}: ScreenRecorderModalProps) {
  const { toast } = useToast();

  // Engine + snapshot state
  const engineRef = useRef<RecordingEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new RecordingEngine(recordingApiClient);
  }
  const [snapshot, setSnapshot] = useState<EngineSnapshot>(() => engineRef.current!.getSnapshot());

  // Configuration state
  const [mode, setMode] = useState<RecordingMode>('screen_camera');
  const [quality, setQuality] = useState<RecordingQuality>('720p');
  const [title, setTitle] = useState(() => buildDefaultTitle(defaultTitle));
  const [captureMic, setCaptureMic] = useState(true);
  const [captureSystemAudio, setCaptureSystemAudio] = useState(true);
  const [bubblePosition, setBubblePosition] = useState<CameraBubblePosition>('bottom-right');
  const [bubbleSize, setBubbleSize] = useState<CameraBubbleSize>('md');
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>('default');
  const [selectedVideoId, setSelectedVideoId] = useState<string>('default');

  // Context & Post-recording state
  const [contextLoading, setContextLoading] = useState(false);
  const [recorderContext, setRecorderContext] = useState<RecorderContextResponse | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [hlsStatus, setHlsStatus] = useState<string>('processing');
  const [hlsMasterUrl, setHlsMasterUrl] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [generatingShare, setGeneratingShare] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipHandleRef = useRef<FloatingPipHandle | null>(null);
  const notifiedCompletedIdRef = useRef<number | null>(null);

  const isBusyRecording =
    snapshot.state === 'countdown' ||
    snapshot.state === 'recording' ||
    snapshot.state === 'paused' ||
    snapshot.state === 'finalizing';

  // Subscribe to engine snapshots
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    return engine.subscribe((next) => setSnapshot(next));
  }, []);

  // Dispose engine on unmount
  useEffect(() => {
    const engine = engineRef.current;
    return () => {
      pipHandleRef.current?.close();
      pipHandleRef.current = null;
      engine?.dispose();
    };
  }, []);

  // Refresh title & context when modal opens
  const loadDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
    } catch {
      // silencioso
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    if (snapshot.state === 'idle' || snapshot.state === 'completed' || snapshot.state === 'error') {
      setTitle(buildDefaultTitle(defaultTitle));
      setConfirmDiscard(false);
      setShareUrl(null);
      setHlsMasterUrl(null);
      setHlsStatus('processing');
      notifiedCompletedIdRef.current = null;
    }

    setContextLoading(true);
    setContextError(null);
    recordingApiClient
      .getContext()
      .then((ctx) => setRecorderContext(ctx))
      .catch((err: any) => {
        setContextError(err?.response?.data?.message || 'Não foi possível verificar configuração de armazenamento.');
      })
      .finally(() => setContextLoading(false));

    void loadDevices();
  }, [open, defaultTitle, loadDevices]);

  // Attach preview stream to <video>
  useEffect(() => {
    const videoEl = previewVideoRef.current;
    if (!videoEl) return;
    if (snapshot.previewStream) {
      if (videoEl.srcObject !== snapshot.previewStream) {
        videoEl.srcObject = snapshot.previewStream;
        videoEl.play().catch(() => {});
      }
    } else {
      videoEl.srcObject = null;
    }
  }, [snapshot.previewStream, snapshot.state]);

  // Keep Document PiP controls synchronized
  useEffect(() => {
    const pip = pipHandleRef.current;
    if (!pip) return;
    if (snapshot.state === 'recording' || snapshot.state === 'paused') {
      pip.update({
        state: snapshot.state,
        elapsedSeconds: snapshot.elapsedSeconds,
        cameraStream: snapshot.cameraStream,
      });
    } else {
      pip.close();
      pipHandleRef.current = null;
    }
  }, [snapshot.state, snapshot.elapsedSeconds, snapshot.cameraStream]);

  // Notify parent and poll HLS status when completed
  useEffect(() => {
    const mediaFile = snapshot.completedResult?.mediaFile;
    if (snapshot.state !== 'completed' || !mediaFile) return;

    if (notifiedCompletedIdRef.current !== mediaFile.id) {
      notifiedCompletedIdRef.current = mediaFile.id;
      onCompleted?.(mediaFile);
    }

    const pathToCheck = mediaFile.storage_path || mediaFile.public_url;
    if (!pathToCheck) return;

    let stopped = false;
    let attempts = 0;
    const interval = window.setInterval(async () => {
      if (stopped || attempts >= 40) {
        clearInterval(interval);
        return;
      }
      attempts++;
      try {
        const st = await recordingApiClient.checkTranscodeStatus(pathToCheck);
        if (st?.status === 'ready') {
          setHlsStatus('ready');
          if (st.master_url) setHlsMasterUrl(st.master_url);
          clearInterval(interval);
        } else if (st?.status === 'failed') {
          setHlsStatus('failed');
          clearInterval(interval);
        }
      } catch {
        // continua tentando
      }
    }, 3000);

    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [snapshot.state, snapshot.completedResult, onCompleted]);

  const handleDetectDevices = async () => {
    try {
      const temp = await navigator.mediaDevices.getUserMedia({ audio: true, video: mode !== 'screen' });
      temp.getTracks().forEach((t) => t.stop());
      await loadDevices();
      toast({ title: 'Dispositivos detectados!' });
    } catch {
      toast({
        title: 'Permissão necessária',
        description: 'Autorize câmera e microfone no navegador para listar os dispositivos.',
        variant: 'destructive',
      });
    }
  };

  const handleStartRecording = async () => {
    if (!recorderContext?.r2_configured) {
      toast({
        title: 'Cloudflare R2 não configurado',
        description: 'Configure as credenciais do Cloudflare R2 em Configurações > Integrações antes de gravar.',
        variant: 'destructive',
      });
      return;
    }

    setConfirmDiscard(false);
    setShareUrl(null);
    setHlsMasterUrl(null);
    setHlsStatus('processing');
    notifiedCompletedIdRef.current = null;

    try {
      await engineRef.current?.start(
        {
          mode,
          quality,
          title: title.trim() || buildDefaultTitle(defaultTitle),
          activityId,
          source: 'web',
          captureMic,
          captureSystemAudio: mode !== 'camera' && captureSystemAudio,
          audioDeviceId: selectedAudioId !== 'default' ? selectedAudioId : undefined,
          videoDeviceId: selectedVideoId !== 'default' ? selectedVideoId : undefined,
          bubblePosition,
          bubbleSize,
          mirrorCamera: true,
          uploadStrategy: 'multipart',
        },
        {
          countdownSeconds: 3,
          partSizeBytes: recorderContext?.limits?.part_size_bytes,
        }
      );
      void loadDevices();
    } catch {
      // Erro já exposto via snapshot.error
    }
  };

  const handleOpenPip = async () => {
    if (!engineRef.current || pipHandleRef.current) return;
    try {
      pipHandleRef.current = await openFloatingPipControls(
        {
          state: snapshot.state,
          elapsedSeconds: snapshot.elapsedSeconds,
          cameraStream: snapshot.cameraStream,
        },
        {
          onTogglePause: () => {
            const cur = engineRef.current?.getSnapshot().state;
            if (cur === 'paused') engineRef.current?.resume();
            else if (cur === 'recording') engineRef.current?.pause();
          },
          onStop: () => {
            void engineRef.current?.stop();
          },
          onClose: () => {
            pipHandleRef.current = null;
          },
        }
      );
    } catch {
      toast({
        title: 'Janela flutuante indisponível',
        description: 'Use os controles padrão desta janela.',
      });
    }
  };

  const handleStopRecording = async () => {
    try {
      await engineRef.current?.stop();
    } catch (err: any) {
      toast({
        title: 'Erro ao finalizar gravação',
        description: err?.message || 'A gravação ficou salva localmente para recuperação.',
        variant: 'destructive',
      });
    }
  };

  const handleDiscard = async () => {
    pipHandleRef.current?.close();
    pipHandleRef.current = null;
    await engineRef.current?.discard();
    setConfirmDiscard(false);
  };

  const handleCopyProtectedLink = async () => {
    const mediaFile = snapshot.completedResult?.mediaFile;
    if (!mediaFile?.id) return;

    if (shareUrl) {
      await navigator.clipboard.writeText(shareUrl);
      toast({ title: 'Link protegido copiado!' });
      return;
    }

    setGeneratingShare(true);
    try {
      const res = await recordingApiClient.generateShareToken(mediaFile.id, { expires_hours: 720 });
      setShareUrl(res.watch_url);
      await navigator.clipboard.writeText(res.watch_url);
      toast({
        title: 'Link protegido gerado e copiado!',
        description: 'Qualquer pessoa com este link pode assistir sem expor a URL do bucket.',
      });
    } catch {
      toast({ title: 'Erro ao gerar link protegido.', variant: 'destructive' });
    } finally {
      setGeneratingShare(false);
    }
  };

  const handleModalOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isBusyRecording) {
      toast({
        title: 'Gravação em andamento',
        description: 'Conclua ou descarte a gravação antes de fechar esta janela.',
        variant: 'destructive',
      });
      return;
    }
    if (!nextOpen && snapshot.state === 'completed') {
      void engineRef.current?.discard();
    }
    onOpenChange(nextOpen);
  };

  const completedMedia = snapshot.completedResult?.mediaFile;
  const finalizingPercent =
    snapshot.uploadProgress.totalRecordedBytes > 0
      ? Math.min(
          99,
          Math.round((snapshot.uploadProgress.uploadedBytes / snapshot.uploadProgress.totalRecordedBytes) * 100)
        )
      : 50;

  return (
    <Dialog open={open} onOpenChange={handleModalOpenChange}>
      <DialogContent
        className="max-w-3xl max-h-[92vh] overflow-y-auto"
        onEscapeKeyDown={(e) => {
          if (isBusyRecording) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isBusyRecording) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Video className="w-5 h-5 text-rose-500" />
            Estúdio de Gravação (Estilo Loom)
            {snapshot.codecLabel && (snapshot.state === 'recording' || snapshot.state === 'paused') && (
              <Badge variant="outline" className="ml-2 text-[10px] font-normal">
                {snapshot.codecLabel}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            Grave aulas longas com envio contínuo para a nuvem e conversão automática para streaming HLS.
          </DialogDescription>
        </DialogHeader>

        {/* ── Etapa 1: Setup ──────────────────────────────────────────── */}
        {(snapshot.state === 'idle' || snapshot.state === 'setup' || snapshot.state === 'error') && (
          <div className="space-y-5 pt-1">
            {contextLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground p-3 rounded-lg border">
                <Loader2 className="w-4 h-4 animate-spin" /> Verificando armazenamento Cloudflare R2...
              </div>
            ) : contextError || !recorderContext?.r2_configured ? (
              <div className="p-3.5 rounded-xl border border-red-500/40 bg-red-950/20 text-red-300 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                <div>
                  <p className="font-semibold">Armazenamento R2 não disponível</p>
                  <p className="mt-0.5 opacity-90">
                    {contextError ||
                      'Configure o Cloudflare R2 em Configurações > Integrações para habilitar gravações direto na nuvem.'}
                  </p>
                </div>
              </div>
            ) : null}

            {snapshot.error && (
              <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold">Atenção</p>
                  <p className="mt-0.5">{snapshot.error}</p>
                </div>
              </div>
            )}

            {/* Título */}
            <div className="space-y-1.5">
              <Label htmlFor="rec-title" className="text-xs font-semibold">
                Título da gravação
              </Label>
              <Input
                id="rec-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Aula 03 — Introdução à Plataforma"
              />
            </div>

            {/* Modo */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">O que deseja gravar?</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'screen_camera' as RecordingMode,
                    label: 'Tela + Câmera',
                    desc: 'Apresentação com sua bolha no canto',
                    icon: MonitorSmartphone,
                  },
                  {
                    id: 'screen' as RecordingMode,
                    label: 'Somente Tela',
                    desc: 'Mais leve para aulas de 1–2 horas',
                    icon: Monitor,
                  },
                  {
                    id: 'camera' as RecordingMode,
                    label: 'Somente Câmera',
                    desc: 'Recados, boas-vindas e feedbacks',
                    icon: Camera,
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMode(opt.id)}
                      className={`text-left rounded-xl border p-3 transition-all flex flex-col gap-1.5 ${
                        active
                          ? 'border-rose-500 bg-rose-500/10 ring-1 ring-rose-500/40'
                          : 'border-border hover:border-rose-500/40 bg-card'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className={`w-4 h-4 ${active ? 'text-rose-500' : 'text-muted-foreground'}`} />
                        <span className="text-sm font-semibold">{opt.label}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dispositivos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border p-3.5 bg-muted/20">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5" /> Microfone
                  </Label>
                  <Switch checked={captureMic} onCheckedChange={setCaptureMic} />
                </div>
                {captureMic && (
                  <Select value={selectedAudioId} onValueChange={setSelectedAudioId}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Microfone padrão" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Microfone padrão do sistema</SelectItem>
                      {audioDevices
                        .filter((d) => Boolean(d.deviceId))
                        .map((d, idx) => (
                          <SelectItem key={d.deviceId} value={d.deviceId}>
                            {d.label || `Microfone ${idx + 1}`}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              {mode !== 'screen' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" /> Câmera
                    </Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleDetectDevices}
                      className="h-6 px-2 text-[11px]"
                    >
                      Detectar
                    </Button>
                  </div>
                  <Select value={selectedVideoId} onValueChange={setSelectedVideoId}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Câmera padrão" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Câmera padrão do sistema</SelectItem>
                      {videoDevices
                        .filter((d) => Boolean(d.deviceId))
                        .map((d, idx) => (
                          <SelectItem key={d.deviceId} value={d.deviceId}>
                            {d.label || `Câmera ${idx + 1}`}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-lg border bg-background px-3 py-2">
                  <div>
                    <p className="text-xs font-medium">Áudio da aba / sistema</p>
                    <p className="text-[11px] text-muted-foreground">Captura som de vídeos ou slides</p>
                  </div>
                  <Switch checked={captureSystemAudio} onCheckedChange={setCaptureSystemAudio} />
                </div>
              )}

              {mode === 'screen_camera' && (
                <>
                  <div className="flex items-center justify-between rounded-lg border bg-background px-3 py-2">
                    <div>
                      <p className="text-xs font-medium">Áudio da aba / sistema</p>
                      <p className="text-[11px] text-muted-foreground">Marque &quot;Compartilhar áudio&quot; ao escolher</p>
                    </div>
                    <Switch checked={captureSystemAudio} onCheckedChange={setCaptureSystemAudio} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Posição da bolha</Label>
                      <Select
                        value={bubblePosition}
                        onValueChange={(v) => setBubblePosition(v as CameraBubblePosition)}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="bottom-right">Inferior direita</SelectItem>
                          <SelectItem value="bottom-left">Inferior esquerda</SelectItem>
                          <SelectItem value="top-right">Superior direita</SelectItem>
                          <SelectItem value="top-left">Superior esquerda</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Tamanho da bolha</Label>
                      <Select value={bubbleSize} onValueChange={(v) => setBubbleSize(v as CameraBubbleSize)}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="sm">Pequena</SelectItem>
                          <SelectItem value="md">Média</SelectItem>
                          <SelectItem value="lg">Grande</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Qualidade */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border p-3.5">
              <div>
                <Label className="text-xs font-semibold">Qualidade da captura</Label>
                <p className="text-[11px] text-muted-foreground">
                  720p gera arquivos mais leves e processa muito mais rápido em aulas de 60+ min.
                </p>
              </div>
              <Select value={quality} onValueChange={(v) => setQuality(v as RecordingQuality)}>
                <SelectTrigger className="w-full sm:w-56 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="720p">720p HD (Recomendado)</SelectItem>
                  <SelectItem value="1080p">1080p Full HD (Captura)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={handleStartRecording}
                disabled={contextLoading || !recorderContext?.r2_configured}
                className="bg-rose-600 hover:bg-rose-700 text-white"
              >
                <Video className="w-4 h-4 mr-2" />
                Iniciar gravação
              </Button>
            </div>
          </div>
        )}

        {/* ── Etapa 2: Contagem Regressiva ────────────────────────────── */}
        {snapshot.state === 'countdown' && (
          <div className="py-14 flex flex-col items-center justify-center gap-4 text-center">
            <div className="w-24 h-24 rounded-full bg-rose-500/15 border-2 border-rose-500 flex items-center justify-center">
              <span className="text-5xl font-black text-rose-500 tabular-nums">{snapshot.countdownValue}</span>
            </div>
            <div>
              <p className="text-base font-semibold">Prepare-se, a gravação vai começar...</p>
              <p className="text-xs text-muted-foreground mt-1">
                O upload contínuo em partes iniciará automaticamente em segundo plano.
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handleDiscard}>
              Cancelar
            </Button>
          </div>
        )}

        {/* ── Etapa 3: Gravando / Pausado ─────────────────────────────── */}
        {(snapshot.state === 'recording' || snapshot.state === 'paused') && (
          <div className="space-y-4">
            {/* Barra superior ao vivo */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-slate-950 text-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-3">
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full ${
                    snapshot.state === 'paused'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-rose-500/20 text-rose-400'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      snapshot.state === 'paused' ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
                    }`}
                  />
                  {snapshot.state === 'paused' ? 'PAUSADO' : 'REC'}
                </span>
                <span className="font-mono text-xl font-bold tabular-nums">
                  {formatRecorderDuration(snapshot.elapsedSeconds)}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {captureMic && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-slate-200 hover:bg-slate-800"
                      onClick={() => engineRef.current?.setMicMuted(!snapshot.micMuted)}
                      title={snapshot.micMuted ? 'Ativar microfone' : 'Silenciar microfone'}
                    >
                      {snapshot.micMuted ? (
                        <MicOff className="w-4 h-4 text-rose-400" />
                      ) : (
                        <Mic className="w-4 h-4 text-emerald-400" />
                      )}
                    </Button>
                    <div className="w-16 h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-100"
                        style={{
                          width: `${snapshot.micMuted ? 0 : Math.min(100, Math.round(snapshot.micLevel * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {isDocumentPipSupported() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 text-xs"
                    onClick={handleOpenPip}
                  >
                    <PictureInPicture2 className="w-3.5 h-3.5 mr-1.5" />
                    Flutuante
                  </Button>
                )}
              </div>
            </div>

            {/* Preview ao vivo */}
            <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border">
              <video
                ref={previewVideoRef}
                muted
                autoPlay
                playsInline
                className={`w-full h-full object-contain ${mode === 'camera' ? '-scale-x-100' : ''}`}
              />
            </div>

            {/* Ajuste ao vivo da bolha */}
            {mode === 'screen_camera' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-lg border px-3 py-2 bg-muted/20">
                <span className="font-medium text-muted-foreground">Ajuste ao vivo da webcam:</span>
                <div className="flex items-center gap-2">
                  <Select
                    value={bubblePosition}
                    onValueChange={(v) => {
                      const pos = v as CameraBubblePosition;
                      setBubblePosition(pos);
                      engineRef.current?.updateBubble({ position: pos });
                    }}
                  >
                    <SelectTrigger className="h-7 w-40 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bottom-right">Inferior direita</SelectItem>
                      <SelectItem value="bottom-left">Inferior esquerda</SelectItem>
                      <SelectItem value="top-right">Superior direita</SelectItem>
                      <SelectItem value="top-left">Superior esquerda</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={bubbleSize}
                    onValueChange={(v) => {
                      const sz = v as CameraBubbleSize;
                      setBubbleSize(sz);
                      engineRef.current?.updateBubble({ size: sz });
                    }}
                  >
                    <SelectTrigger className="h-7 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sm">Pequena</SelectItem>
                      <SelectItem value="md">Média</SelectItem>
                      <SelectItem value="lg">Grande</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {/* Status de upload ao vivo */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                {snapshot.uploadProgress.isOffline ? (
                  <>
                    <WifiOff className="w-4 h-4 text-amber-500" />
                    <span className="text-amber-500 font-medium">
                      Sem conexão — gravação protegida localmente; o envio retomará sozinho.
                    </span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-4 h-4 text-emerald-500" />
                    <span>
                      Salvo na nuvem ao vivo:{' '}
                      <strong>{formatRecorderBytes(snapshot.uploadProgress.uploadedBytes)}</strong> (
                      {snapshot.uploadProgress.partsUploaded} parte(s)
                      {snapshot.uploadProgress.partsInFlight > 0
                        ? `, ${snapshot.uploadProgress.partsInFlight} enviando...`
                        : ''}
                      )
                    </span>
                  </>
                )}
              </div>
              <span className="text-muted-foreground">
                Total capturado: {formatRecorderBytes(snapshot.uploadProgress.totalRecordedBytes)}
              </span>
            </div>

            {/* Controles principais */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                {confirmDiscard ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-destructive font-medium">Confirmar descarte?</span>
                    <Button type="button" size="sm" variant="destructive" onClick={handleDiscard}>
                      Sim, descartar
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDiscard(false)}>
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmDiscard(true)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="w-4 h-4 mr-1.5" />
                    Descartar
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {snapshot.state === 'paused' ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => engineRef.current?.resume()}
                  >
                    <Play className="w-4 h-4 mr-1.5" />
                    Retomar
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => engineRef.current?.pause()}
                  >
                    <Pause className="w-4 h-4 mr-1.5" />
                    Pausar
                  </Button>
                )}

                <Button
                  type="button"
                  onClick={handleStopRecording}
                  className="bg-rose-600 hover:bg-rose-700 text-white"
                >
                  <Square className="w-4 h-4 mr-1.5 fill-current" />
                  Concluir gravação
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Etapa 4: Finalizando ────────────────────────────────────── */}
        {snapshot.state === 'finalizing' && (
          <div className="py-12 space-y-4 text-center max-w-md mx-auto">
            <Loader2 className="w-10 h-10 animate-spin text-rose-500 mx-auto" />
            <div>
              <p className="text-base font-semibold">Finalizando e consolidando sua gravação...</p>
              <p className="text-xs text-muted-foreground mt-1">
                Enviando o bloco final ({formatRecorderBytes(snapshot.uploadProgress.bufferedBytes)} restantes) e
                iniciando streaming HLS. Não feche esta aba.
              </p>
            </div>
            <Progress value={finalizingPercent} className="h-2" />
          </div>
        )}

        {/* ── Etapa 5: Concluído ──────────────────────────────────────── */}
        {snapshot.state === 'completed' && completedMedia && (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1 min-w-0">
                <p className="text-sm font-semibold">Gravação concluída com sucesso!</p>
                <p className="text-xs text-muted-foreground truncate">
                  {completedMedia.original_name} • {formatRecorderDuration(completedMedia.duration_seconds || snapshot.elapsedSeconds)} •{' '}
                  {completedMedia.formatted_size || formatRecorderBytes(completedMedia.size_bytes || 0)}
                </p>
                <div className="flex items-center gap-2 pt-1 text-xs">
                  {hlsStatus === 'ready' ? (
                    <Badge className="bg-emerald-600 text-white gap-1">
                      <Sparkles className="w-3 h-3" /> Streaming HLS 720p pronto!
                    </Badge>
                  ) : hlsStatus === 'failed' ? (
                    <Badge variant="destructive">Falha na otimização HLS (arquivo original preservado)</Badge>
                  ) : (
                    <Badge variant="secondary" className="gap-1.5">
                      <Loader2 className="w-3 h-3 animate-spin" /> Otimizando HLS em segundo plano...
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            {contextMode === 'activity' && (
              <p className="text-xs text-muted-foreground">
                A gravação já foi vinculada automaticamente a esta atividade. Você pode continuar editando o curso enquanto o streaming HLS termina em segundo plano.
              </p>
            )}

            {shareUrl && (
              <div className="flex items-center gap-2">
                <Input value={shareUrl} readOnly className="text-xs font-mono" />
                <Button size="icon" variant="outline" onClick={handleCopyProtectedLink} title="Copiar">
                  <Copy className="w-4 h-4" />
                </Button>
                <Button size="icon" variant="outline" asChild title="Abrir link">
                  <a href={shareUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCopyProtectedLink}
                disabled={generatingShare || !completedMedia.id}
              >
                {generatingShare ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <Shield className="w-4 h-4 mr-1.5 text-violet-500" />
                )}
                {shareUrl ? 'Copiar link protegido' : 'Gerar e copiar link protegido (/watch)'}
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    void engineRef.current?.discard();
                    setShareUrl(null);
                  }}
                >
                  Gravar outro
                </Button>
                <Button type="button" onClick={() => handleModalOpenChange(false)}>
                  {hlsMasterUrl || contextMode === 'activity' ? 'Concluir' : 'Fechar'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
