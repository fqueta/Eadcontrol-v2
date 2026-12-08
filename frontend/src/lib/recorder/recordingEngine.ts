import { selectBestRecordingFormat } from './codecSelector';
import { CaptureStrategyFactory } from './strategies/capture/CaptureStrategyFactory';
import type { AcquiredCapture } from './strategies/capture/CaptureStrategy';
import { UploadStrategyFactory } from './strategies/upload/UploadStrategyFactory';
import type { UploadStrategy } from './strategies/upload/UploadStrategy';
import type {
  CameraBubblePosition,
  CameraBubbleSize,
  CompletedRecordingResult,
  EngineSnapshot,
  RecorderApiClient,
  RecorderState,
  RecordingConfig,
  UploadProgress,
} from './types';

const EMPTY_PROGRESS: UploadProgress = {
  uploadedBytes: 0,
  bufferedBytes: 0,
  totalRecordedBytes: 0,
  partsUploaded: 0,
  partsInFlight: 0,
  isOffline: false,
  lastError: null,
};

/**
 * Orquestrador agnóstico de UI do gravador estilo Loom.
 * Gerencia captura, mixagem, gravação chunked (5s), upload contínuo e recuperação de falhas.
 */
export class RecordingEngine {
  private apiClient: RecorderApiClient;
  private listeners = new Set<(snapshot: EngineSnapshot) => void>();

  private state: RecorderState = 'idle';
  private config: RecordingConfig | null = null;
  private capture: AcquiredCapture | null = null;
  private uploadStrategy: UploadStrategy | null = null;
  private unsubscribeUploadProgress: (() => void) | null = null;
  private mediaRecorder: MediaRecorder | null = null;

  private startedAtMs = 0;
  private pausedAccumulatedMs = 0;
  private pauseStartedAtMs: number | null = null;
  private elapsedSeconds = 0;
  private countdownValue = 0;
  private micLevel = 0;
  private micMuted = false;
  private codecLabel = '';
  private uploadProgress: UploadProgress = { ...EMPTY_PROGRESS };
  private completedResult: CompletedRecordingResult | null = null;
  private error: string | null = null;

  private meterTimer: number | null = null;
  private countdownCancelled = false;
  private chunkQueueChain: Promise<void> = Promise.resolve();
  private stopPromise: Promise<CompletedRecordingResult | null> | null = null;
  private beforeUnloadAttached = false;

  constructor(apiClient: RecorderApiClient) {
    this.apiClient = apiClient;
  }

  getSnapshot(): EngineSnapshot {
    return {
      state: this.state,
      elapsedSeconds: this.elapsedSeconds,
      countdownValue: this.countdownValue,
      micLevel: this.micLevel,
      micMuted: this.micMuted,
      uploadProgress: this.uploadProgress,
      previewStream: this.capture?.previewStream ?? null,
      cameraStream: this.capture?.cameraStream ?? null,
      completedResult: this.completedResult,
      error: this.error,
      codecLabel: this.codecLabel,
    };
  }

  subscribe(listener: (snapshot: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
  }

  private handleBeforeUnload = (e: BeforeUnloadEvent) => {
    if (
      this.state === 'recording' ||
      this.state === 'paused' ||
      this.state === 'finalizing' ||
      this.state === 'countdown'
    ) {
      e.preventDefault();
      e.returnValue = '';
    }
  };

  private setBeforeUnloadGuard(active: boolean): void {
    if (typeof window === 'undefined') return;
    if (active && !this.beforeUnloadAttached) {
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      this.beforeUnloadAttached = true;
    } else if (!active && this.beforeUnloadAttached) {
      window.removeEventListener('beforeunload', this.handleBeforeUnload);
      this.beforeUnloadAttached = false;
    }
  }

  async start(
    config: RecordingConfig,
    options?: { countdownSeconds?: number; partSizeBytes?: number }
  ): Promise<void> {
    if (this.state === 'recording' || this.state === 'paused' || this.state === 'finalizing') {
      return;
    }

    this.resetInternalState();
    this.config = config;
    this.error = null;
    this.completedResult = null;
    this.countdownCancelled = false;

    const captureStrategy = CaptureStrategyFactory.create(config.mode);

    try {
      this.capture = await captureStrategy.acquire(config);
    } catch (err: any) {
      this.state = 'error';
      this.error = this.formatCaptureError(err);
      this.emit();
      throw err;
    }

    this.capture.onSystemStop(() => {
      if (this.state === 'recording' || this.state === 'paused') {
        void this.stop().catch(() => {});
      }
    });

    this.setBeforeUnloadGuard(true);
    this.startMeterTimer();

    const countdownSeconds = options?.countdownSeconds ?? 3;
    if (countdownSeconds > 0) {
      this.state = 'countdown';
      for (let i = countdownSeconds; i >= 1; i--) {
        if (this.countdownCancelled) {
          this.cleanupCaptureOnly();
          this.state = 'idle';
          this.setBeforeUnloadGuard(false);
          this.emit();
          return;
        }
        this.countdownValue = i;
        this.emit();
        await new Promise((r) => setTimeout(r, 1000));
      }
    }

    if (this.countdownCancelled || !this.capture) {
      this.cleanupCaptureOnly();
      this.state = 'idle';
      this.setBeforeUnloadGuard(false);
      this.emit();
      return;
    }

    const format = selectBestRecordingFormat(config.quality);
    this.codecLabel = format.label;

    const strategyType = config.uploadStrategy ?? 'multipart';
    this.uploadStrategy = UploadStrategyFactory.create(strategyType, this.apiClient);
    this.unsubscribeUploadProgress = this.uploadStrategy.onProgress((p) => {
      this.uploadProgress = p;
      this.emit();
    });

    const baseTitle =
      config.title?.trim() ||
      `Gravacao-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;
    const filename = baseTitle.endsWith(`.${format.extension}`)
      ? baseTitle
      : `${baseTitle}.${format.extension}`;

    try {
      await this.uploadStrategy.start({
        filename,
        mimeType: format.baseMimeType,
        config,
        partSizeBytes: options?.partSizeBytes,
      });
    } catch (err: any) {
      this.cleanupCaptureOnly();
      this.setBeforeUnloadGuard(false);
      this.state = 'error';
      this.error = err?.response?.data?.message || err?.message || 'Não foi possível iniciar sessão de gravação.';
      this.emit();
      throw err;
    }

    try {
      this.mediaRecorder = new MediaRecorder(this.capture.recordingStream, {
        mimeType: format.mimeType,
        videoBitsPerSecond: format.videoBitsPerSecond,
        audioBitsPerSecond: format.audioBitsPerSecond,
      });
    } catch {
      this.mediaRecorder = new MediaRecorder(this.capture.recordingStream);
    }

    this.startedAtMs = Date.now();
    this.pausedAccumulatedMs = 0;
    this.pauseStartedAtMs = null;
    this.elapsedSeconds = 0;
    this.chunkQueueChain = Promise.resolve();

    this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0 && this.uploadStrategy) {
        const blob = event.data;
        const duration = this.computeElapsedSeconds();
        this.chunkQueueChain = this.chunkQueueChain
          .then(() => this.uploadStrategy?.appendChunk(blob, duration))
          .catch(() => {});
      }
    };

    this.mediaRecorder.start(5000);
    this.state = 'recording';
    this.countdownValue = 0;
    this.emit();
  }

  pause(): void {
    if (this.state !== 'recording' || !this.mediaRecorder) return;
    if (this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.pause();
    }
    this.capture?.setPaused?.(true);
    this.pauseStartedAtMs = Date.now();
    this.state = 'paused';
    this.emit();
  }

  resume(): void {
    if (this.state !== 'paused' || !this.mediaRecorder) return;
    if (this.pauseStartedAtMs !== null) {
      this.pausedAccumulatedMs += Date.now() - this.pauseStartedAtMs;
      this.pauseStartedAtMs = null;
    }
    if (this.mediaRecorder.state === 'paused') {
      this.mediaRecorder.resume();
    }
    this.capture?.setPaused?.(false);
    this.state = 'recording';
    this.emit();
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
    this.capture?.audioMixer.setMicMuted(muted);
    this.emit();
  }

  updateBubble(options: {
    position?: CameraBubblePosition;
    size?: CameraBubbleSize;
    mirrorCamera?: boolean;
  }): void {
    this.capture?.updateBubble?.(options);
  }

  async stop(): Promise<CompletedRecordingResult | null> {
    if (this.state === 'countdown') {
      this.countdownCancelled = true;
      return null;
    }

    if (this.stopPromise) {
      return this.stopPromise;
    }

    if (this.state !== 'recording' && this.state !== 'paused') {
      return this.completedResult;
    }

    this.stopPromise = this.performStop();
    try {
      return await this.stopPromise;
    } finally {
      this.stopPromise = null;
    }
  }

  private async performStop(): Promise<CompletedRecordingResult | null> {
    if (this.pauseStartedAtMs !== null) {
      this.pausedAccumulatedMs += Date.now() - this.pauseStartedAtMs;
      this.pauseStartedAtMs = null;
    }

    const finalDuration = Math.max(1, this.computeElapsedSeconds());
    this.elapsedSeconds = finalDuration;
    this.state = 'finalizing';
    this.emit();

    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const onStop = () => {
          recorder.removeEventListener('stop', onStop);
          resolve();
        };
        recorder.addEventListener('stop', onStop);
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      });
    }

    this.cleanupCaptureOnly();

    // Aguarda todos os chunks pendentes (inclusive o bloco final emitido no stop)
    await this.chunkQueueChain;

    if (!this.uploadStrategy) {
      this.setBeforeUnloadGuard(false);
      this.state = 'error';
      this.error = 'Estratégia de upload não inicializada.';
      this.emit();
      return null;
    }

    try {
      const result = await this.uploadStrategy.finalize({
        durationSeconds: finalDuration,
        title: this.config?.title,
        activityId: this.config?.activityId,
      });

      this.completedResult = result;
      this.state = 'completed';
      this.setBeforeUnloadGuard(false);
      this.emit();
      return result;
    } catch (err: any) {
      this.setBeforeUnloadGuard(false);
      this.state = 'error';
      this.error =
        err?.response?.data?.message ||
        err?.message ||
        'Erro ao finalizar o envio do vídeo. A gravação foi salva localmente para recuperação.';
      this.emit();
      throw err;
    }
  }

  async discard(): Promise<void> {
    this.countdownCancelled = true;
    this.stopMeterTimer();

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.ondataavailable = null;
        this.mediaRecorder.stop();
      } catch {
        // ignora
      }
    }
    this.mediaRecorder = null;

    this.cleanupCaptureOnly();

    if (this.uploadStrategy) {
      await this.uploadStrategy.abort().catch(() => {});
    }

    this.resetInternalState();
    this.state = 'idle';
    this.setBeforeUnloadGuard(false);
    this.emit();
  }

  private computeElapsedSeconds(): number {
    if (!this.startedAtMs) return 0;
    const now = this.pauseStartedAtMs ?? Date.now();
    const activeMs = Math.max(0, now - this.startedAtMs - this.pausedAccumulatedMs);
    return Math.round(activeMs / 1000);
  }

  private startMeterTimer(): void {
    this.stopMeterTimer();
    this.meterTimer = window.setInterval(() => {
      if (this.state === 'recording') {
        this.elapsedSeconds = this.computeElapsedSeconds();
      }
      if (this.capture) {
        this.micLevel = this.capture.audioMixer.getMicLevel();
      }
      if (this.state === 'recording' || this.state === 'paused' || this.state === 'countdown') {
        this.emit();
      }
    }, 250);
  }

  private stopMeterTimer(): void {
    if (this.meterTimer !== null) {
      clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
  }

  private cleanupCaptureOnly(): void {
    this.stopMeterTimer();
    if (this.capture) {
      this.capture.cleanup();
      this.capture = null;
    }
    this.micLevel = 0;
  }

  private resetInternalState(): void {
    this.stopMeterTimer();
    this.unsubscribeUploadProgress?.();
    this.unsubscribeUploadProgress = null;
    this.uploadStrategy = null;
    this.mediaRecorder = null;
    this.startedAtMs = 0;
    this.pausedAccumulatedMs = 0;
    this.pauseStartedAtMs = null;
    this.elapsedSeconds = 0;
    this.countdownValue = 0;
    this.micLevel = 0;
    this.micMuted = false;
    this.uploadProgress = { ...EMPTY_PROGRESS };
  }

  private formatCaptureError(err: any): string {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Permissão de tela, câmera ou microfone negada ou cancelada.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Nenhuma câmera ou microfone encontrado no dispositivo.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'A câmera ou microfone já está em uso por outro aplicativo.';
    }
    return err?.message || 'Não foi possível iniciar a captura de mídia.';
  }

  dispose(): void {
    this.countdownCancelled = true;
    this.setBeforeUnloadGuard(false);
    this.cleanupCaptureOnly();
    this.unsubscribeUploadProgress?.();
    this.unsubscribeUploadProgress = null;
    this.listeners.clear();
  }
}
