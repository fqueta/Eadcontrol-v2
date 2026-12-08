import type { CompletedRecordingResult, RecorderApiClient, UploadProgress } from '../../types';
import type { UploadFinalizeParams, UploadStartParams, UploadStrategy } from './UploadStrategy';

/**
 * Estratégia alternativa de upload único (Single PUT), útil como fallback para clipes curtos.
 */
export class SinglePutUploadStrategy implements UploadStrategy {
  readonly name = 'single_put_r2';

  private apiClient: RecorderApiClient;
  private listeners = new Set<(progress: UploadProgress) => void>();
  private chunks: Blob[] = [];
  private filename = 'gravacao.webm';
  private mimeType = 'video/webm';
  private totalRecordedBytes = 0;
  private uploadedBytes = 0;
  private activityId?: number;
  private aborted = false;

  constructor(apiClient: RecorderApiClient) {
    this.apiClient = apiClient;
  }

  async start(params: UploadStartParams): Promise<void> {
    this.aborted = false;
    this.chunks = [];
    this.filename = params.filename;
    this.mimeType = params.mimeType;
    this.activityId = params.config.activityId;
    this.totalRecordedBytes = 0;
    this.uploadedBytes = 0;
    this.emitProgress();
  }

  async appendChunk(blob: Blob): Promise<void> {
    if (this.aborted || blob.size <= 0) return;
    this.chunks.push(blob);
    this.totalRecordedBytes += blob.size;
    this.emitProgress();
  }

  async finalize(params: UploadFinalizeParams): Promise<CompletedRecordingResult> {
    if (!this.apiClient.presignSingleUpload || !this.apiClient.requestTranscode) {
      throw new Error('Estratégia Single PUT não suportada pelo cliente de API atual.');
    }

    if (this.totalRecordedBytes === 0) {
      throw new Error('Nenhum dado de vídeo foi gravado.');
    }

    const fullBlob = new Blob(this.chunks, { type: this.mimeType });
    const presigned = await this.apiClient.presignSingleUpload(this.filename, this.mimeType);

    const res = await fetch(presigned.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': this.mimeType },
      body: fullBlob,
    });

    if (!res.ok) {
      throw new Error(`Falha no upload direto (HTTP ${res.status}).`);
    }

    this.uploadedBytes = fullBlob.size;
    this.emitProgress();

    await this.apiClient.requestTranscode({
      path: presigned.path,
      activity_id: params.activityId ?? this.activityId,
      media_file_id: presigned.media_file_id ?? undefined,
      duration_hint: Math.max(1, Math.round(params.durationSeconds)),
    });

    return {
      mediaFile: {
        id: presigned.media_file_id ?? 0,
        original_name: params.title || this.filename,
        storage_path: presigned.path,
        public_url: presigned.public_url,
        effective_stream_url: presigned.public_url,
        mime_type: this.mimeType,
        size_bytes: fullBlob.size,
        duration_seconds: Math.round(params.durationSeconds),
        status: 'processing',
      },
    };
  }

  async abort(): Promise<void> {
    this.aborted = true;
    this.chunks = [];
    this.totalRecordedBytes = 0;
    this.uploadedBytes = 0;
    this.emitProgress();
  }

  getProgress(): UploadProgress {
    return {
      uploadedBytes: this.uploadedBytes,
      bufferedBytes: this.totalRecordedBytes - this.uploadedBytes,
      totalRecordedBytes: this.totalRecordedBytes,
      partsUploaded: this.uploadedBytes > 0 ? 1 : 0,
      partsInFlight: 0,
      isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
      lastError: null,
    };
  }

  onProgress(listener: (progress: UploadProgress) => void): () => void {
    this.listeners.add(listener);
    listener(this.getProgress());
    return () => this.listeners.delete(listener);
  }

  private emitProgress(): void {
    const snap = this.getProgress();
    this.listeners.forEach((cb) => cb(snap));
  }
}
