import { IndexedDbChunkStore } from '../../indexedDbBuffer';
import type {
  CompletedRecordingResult,
  PendingLocalSession,
  RecorderApiClient,
  UploadProgress,
  UploadedPartRecord,
} from '../../types';
import type { UploadFinalizeParams, UploadStartParams, UploadStrategy } from './UploadStrategy';

interface BufferedChunkItem {
  blob: Blob;
  dbId: number | null;
  size: number;
}

interface PendingPartJob {
  partNumber: number;
  blob: Blob;
  size: number;
  dbIds: number[];
  durationSeconds: number;
}

const DEFAULT_PART_SIZE = 8 * 1024 * 1024; // 8 MB (acima do mínimo S3/R2 de 5 MB)
const MAX_CONCURRENCY = 2;
const MAX_PART_RETRIES = 5;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForOnline(): Promise<void> {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const handler = () => {
      window.removeEventListener('online', handler);
      resolve();
    };
    window.addEventListener('online', handler);
  });
}

async function putPartDirect(uploadUrl: string, body: Blob): Promise<string> {
  // CRÍTICO: não enviar Content-Type nem Authorization no PUT presigned de UploadPart no R2
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    body,
  });

  if (!response.ok) {
    throw new Error(`Falha ao enviar parte para o armazenamento (HTTP ${response.status}).`);
  }

  const etag = response.headers.get('ETag') || response.headers.get('etag');
  if (!etag) {
    throw new Error(
      'ETag não retornado pelo armazenamento (verifique se ExposeHeaders: ["ETag"] está ativo no CORS do bucket R2).'
    );
  }

  return etag.replace(/"/g, '');
}

/**
 * Estratégia de Upload Contínuo em Partes (S3/R2 Multipart + IndexedDB fallback).
 * Projeta segurança para aulas de 1–2+ horas mantendo RAM baixa e permitindo recuperação pós-queda.
 */
export class MultipartStreamingUploadStrategy implements UploadStrategy {
  readonly name = 'multipart_r2_streaming';

  private store = new IndexedDbChunkStore();
  private apiClient: RecorderApiClient;
  private listeners = new Set<(progress: UploadProgress) => void>();

  private localSession: PendingLocalSession | null = null;
  private partSizeBytes = DEFAULT_PART_SIZE;
  private chunkSeq = 0;

  private buffer: BufferedChunkItem[] = [];
  private bufferedBytes = 0;
  private totalRecordedBytes = 0;
  private latestDurationSeconds = 0;

  private queue: PendingPartJob[] = [];
  private inFlightCount = 0;
  private confirmedParts = new Map<number, UploadedPartRecord>();
  private aborted = false;
  private lastError: string | null = null;
  private queueIdleResolvers: Array<() => void> = [];
  private failedJobs: PendingPartJob[] = [];
  private onlineListenerAttached = false;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(apiClient: RecorderApiClient) {
    this.apiClient = apiClient;
  }

  private handleOnlineEvent = () => {
    this.lastError = null;
    if (this.failedJobs.length > 0) {
      const retry = this.failedJobs.splice(0);
      this.queue.push(...retry);
    }
    this.emitProgress();
    this.pumpQueue();
  };

  async start(params: UploadStartParams): Promise<void> {
    this.aborted = false;
    this.partSizeBytes = Math.max(5 * 1024 * 1024, params.partSizeBytes ?? DEFAULT_PART_SIZE);

    const remoteSession = await this.apiClient.initiateSession({
      filename: params.filename,
      title: params.config.title,
      mime_type: params.mimeType,
      mode: params.config.mode,
      source: params.config.source ?? 'web',
      quality: params.config.quality,
      activity_id: params.config.activityId,
    });

    const localId = `rec_${remoteSession.uuid}`;
    this.localSession = {
      localId,
      remoteUuid: remoteSession.uuid,
      uploadId: remoteSession.upload_id,
      storagePath: remoteSession.storage_path,
      originalName: remoteSession.original_name,
      mimeType: remoteSession.mime_type,
      mode: params.config.mode,
      quality: params.config.quality,
      activityId: params.config.activityId ?? null,
      partSizeBytes: this.partSizeBytes,
      nextPartNumber: 1,
      uploadedParts: [],
      uploadedBytes: 0,
      durationSeconds: 0,
      status: 'recording',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    await this.store.saveSession(this.localSession);

    if (typeof window !== 'undefined' && !this.onlineListenerAttached) {
      window.addEventListener('online', this.handleOnlineEvent);
      this.onlineListenerAttached = true;
    }

    this.emitProgress();
  }

  async appendChunk(blob: Blob, durationSeconds: number): Promise<void> {
    if (this.aborted || !this.localSession || blob.size <= 0) {
      return;
    }

    this.latestDurationSeconds = Math.max(this.latestDurationSeconds, Math.round(durationSeconds));
    this.totalRecordedBytes += blob.size;
    this.bufferedBytes += blob.size;

    const seq = ++this.chunkSeq;
    const dbId = await this.store.appendChunk({
      sessionLocalId: this.localSession.localId,
      seq,
      blob,
      size: blob.size,
      durationSeconds: this.latestDurationSeconds,
      createdAt: Date.now(),
    });

    this.buffer.push({ blob, dbId, size: blob.size });

    while (this.bufferedBytes >= this.partSizeBytes) {
      this.enqueueBufferAsPart(false);
    }

    this.emitProgress();
  }

  private enqueueBufferAsPart(isFinal = false): void {
    if (!this.localSession || this.buffer.length === 0) return;

    const items = this.buffer.splice(0);
    const combinedBlob = new Blob(
      items.map((item) => item.blob),
      { type: this.localSession.mimeType }
    );
    const dbIds = items
      .map((item) => item.dbId)
      .filter((id): id is number => typeof id === 'number');

    let partBlob: Blob;
    if (!isFinal && combinedBlob.size > this.partSizeBytes) {
      // Cloudflare R2 exige que todas as partes não-finais tenham exatamente o mesmo tamanho
      partBlob = combinedBlob.slice(0, this.partSizeBytes, this.localSession.mimeType);
      const remainderBlob = combinedBlob.slice(this.partSizeBytes, combinedBlob.size, this.localSession.mimeType);
      this.buffer.push({ blob: remainderBlob, size: remainderBlob.size });
      this.bufferedBytes = remainderBlob.size;
    } else {
      partBlob = combinedBlob;
      this.bufferedBytes = 0;
    }

    const partNumber = this.localSession.nextPartNumber++;

    this.queue.push({
      partNumber,
      blob: partBlob,
      size: partBlob.size,
      dbIds,
      durationSeconds: this.latestDurationSeconds,
    });

    this.pumpQueue();
  }

  private pumpQueue(): void {
    if (this.aborted) return;

    while (this.inFlightCount < MAX_CONCURRENCY && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.inFlightCount++;
      this.emitProgress();

      this.processPartJob(job)
        .catch(() => {
          // tratado internamente em processPartJob
        })
        .finally(() => {
          this.inFlightCount--;
          this.emitProgress();
          if (!this.aborted) {
            this.pumpQueue();
          }
          if (this.inFlightCount === 0 && this.queue.length === 0) {
            const resolvers = this.queueIdleResolvers.splice(0);
            resolvers.forEach((r) => r());
          }
        });
    }
  }

  private async processPartJob(job: PendingPartJob): Promise<void> {
    if (!this.localSession || this.aborted) return;

    let attempt = 0;
    while (attempt < MAX_PART_RETRIES && !this.aborted) {
      try {
        await waitForOnline();
        if (this.aborted) return;

        const presignedList = await this.apiClient.presignParts(this.localSession.remoteUuid, [job.partNumber]);
        const presigned = presignedList[0];
        if (!presigned?.upload_url) {
          throw new Error(`URL pré-assinada não retornada para a parte ${job.partNumber}.`);
        }

        const etag = await putPartDirect(presigned.upload_url, job.blob);

        await this.apiClient.ackPart(this.localSession.remoteUuid, {
          part_number: job.partNumber,
          etag,
          size_bytes: job.size,
          duration_seconds: job.durationSeconds,
        });

        this.confirmedParts.set(job.partNumber, {
          part_number: job.partNumber,
          etag,
          size_bytes: job.size,
        });

        await this.store.deleteChunksByIds(job.dbIds);
        await this.persistSessionProgress(job.durationSeconds);

        this.lastError = null;
        return;
      } catch (err: any) {
        attempt++;
        const msg = err?.response?.data?.message || err?.message || 'Erro de rede ao enviar parte do vídeo.';
        this.lastError = msg;
        this.emitProgress();

        if (attempt >= MAX_PART_RETRIES || this.aborted) {
          this.failedJobs.push(job);
          return;
        }

        const backoffMs = Math.min(16_000, 1000 * Math.pow(2, attempt - 1));
        await sleep(backoffMs);
      }
    }
  }

  private persistSessionProgress(durationSeconds: number): Promise<void> {
    this.persistChain = this.persistChain.then(async () => {
      if (!this.localSession) return;
      const parts = Array.from(this.confirmedParts.values()).sort((a, b) => a.part_number - b.part_number);
      const uploadedBytes = parts.reduce((acc, p) => acc + p.size_bytes, 0);

      this.localSession = {
        ...this.localSession,
        uploadedParts: parts,
        uploadedBytes,
        durationSeconds: Math.max(this.localSession.durationSeconds, durationSeconds),
        updatedAt: Date.now(),
      };

      await this.store.saveSession(this.localSession);
    });
    return this.persistChain;
  }

  private waitForQueueIdle(): Promise<void> {
    if (this.inFlightCount === 0 && this.queue.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.queueIdleResolvers.push(resolve);
    });
  }

  async finalize(params: UploadFinalizeParams): Promise<CompletedRecordingResult> {
    if (!this.localSession) {
      throw new Error('Sessão de gravação não iniciada.');
    }

    if (this.totalRecordedBytes === 0) {
      await this.abort();
      throw new Error('Nenhum dado de vídeo foi capturado durante a gravação.');
    }

    // Re-enfileira eventuais jobs que falharam por oscilação antes de concluir
    if (this.failedJobs.length > 0) {
      this.queue.push(...this.failedJobs.splice(0));
      this.pumpQueue();
    }

    // Envia partes completas de tamanho exato antes da última parte
    while (this.bufferedBytes >= this.partSizeBytes) {
      this.enqueueBufferAsPart(false);
    }

    // Envia restante do buffer como última parte (pode ser menor que 5 MB)
    if (this.buffer.length > 0 && this.bufferedBytes > 0) {
      this.enqueueBufferAsPart(true);
    }

    await this.waitForQueueIdle();

    if (this.failedJobs.length > 0) {
      // Última tentativa para partes que falharam
      this.queue.push(...this.failedJobs.splice(0));
      this.pumpQueue();
      await this.waitForQueueIdle();
    }

    if (this.failedJobs.length > 0) {
      throw new Error(
        this.lastError ||
          'Não foi possível enviar todas as partes da gravação. Ela permanece salva localmente para recuperação.'
      );
    }

    const parts = Array.from(this.confirmedParts.values()).sort((a, b) => a.part_number - b.part_number);
    if (parts.length === 0) {
      throw new Error('Nenhuma parte foi confirmada pelo armazenamento.');
    }

    const result = await this.apiClient.completeSession(this.localSession.remoteUuid, {
      duration_seconds: Math.max(1, Math.round(params.durationSeconds || this.latestDurationSeconds)),
      title: params.title,
      activity_id: params.activityId,
      parts,
    });

    await this.store.deleteSession(this.localSession.localId);
    this.detachListeners();

    return result;
  }

  async abort(): Promise<void> {
    this.aborted = true;
    this.queue = [];
    this.failedJobs = [];
    this.buffer = [];
    this.bufferedBytes = 0;

    const resolvers = this.queueIdleResolvers.splice(0);
    resolvers.forEach((r) => r());

    const session = this.localSession;
    this.detachListeners();

    if (session) {
      await this.apiClient.abortSession(session.remoteUuid).catch(() => {});
      await this.store.deleteSession(session.localId).catch(() => {});
      this.localSession = null;
    }
  }

  private detachListeners(): void {
    if (typeof window !== 'undefined' && this.onlineListenerAttached) {
      window.removeEventListener('online', this.handleOnlineEvent);
      this.onlineListenerAttached = false;
    }
  }

  getProgress(): UploadProgress {
    const uploadedBytes = Array.from(this.confirmedParts.values()).reduce((acc, p) => acc + p.size_bytes, 0);
    return {
      uploadedBytes,
      bufferedBytes: this.bufferedBytes,
      totalRecordedBytes: this.totalRecordedBytes,
      partsUploaded: this.confirmedParts.size,
      partsInFlight: this.inFlightCount + this.queue.length,
      isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
      lastError: this.lastError,
    };
  }

  onProgress(listener: (progress: UploadProgress) => void): () => void {
    this.listeners.add(listener);
    listener(this.getProgress());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitProgress(): void {
    const snapshot = this.getProgress();
    this.listeners.forEach((cb) => cb(snapshot));
  }

  /**
   * Retoma o envio dos chunks locais pendentes no IndexedDB e finaliza a gravação após queda/fechamento da aba.
   */
  static async recoverPendingSession(
    localSession: PendingLocalSession,
    apiClient: RecorderApiClient,
    onProgress?: (percent: number, label: string) => void
  ): Promise<CompletedRecordingResult> {
    const store = new IndexedDbChunkStore();
    const chunks = await store.getSessionChunks(localSession.localId);
    const partsMap = new Map<number, UploadedPartRecord>();
    for (const p of localSession.uploadedParts || []) {
      partsMap.set(p.part_number, p);
    }

    let nextPart = Math.max(localSession.nextPartNumber || 1, partsMap.size + 1);
    const partSize = Math.max(5 * 1024 * 1024, localSession.partSizeBytes || DEFAULT_PART_SIZE);

    // Agrupa os chunks ainda não enviados em partes >= 8 MB (última pode ser menor)
    const groups: Array<{ chunks: typeof chunks; size: number }> = [];
    let currentChunks: typeof chunks = [];
    let currentSize = 0;

    for (const chunk of chunks) {
      currentChunks.push(chunk);
      currentSize += chunk.size;
      if (currentSize >= partSize) {
        groups.push({ chunks: currentChunks, size: currentSize });
        currentChunks = [];
        currentSize = 0;
      }
    }
    if (currentChunks.length > 0 && currentSize > 0) {
      groups.push({ chunks: currentChunks, size: currentSize });
    }

    const totalGroups = groups.length;
    for (let i = 0; i < totalGroups; i++) {
      const group = groups[i];
      const partNumber = nextPart++;
      onProgress?.(
        Math.round(((i + 0.2) / Math.max(1, totalGroups + 1)) * 100),
        `Enviando parte ${i + 1} de ${totalGroups}...`
      );

      const presigned = await apiClient.presignParts(localSession.remoteUuid, [partNumber]);
      const uploadUrl = presigned[0]?.upload_url;
      if (!uploadUrl) {
        throw new Error(`Falha ao obter URL de recuperação para a parte ${partNumber}.`);
      }

      const body = new Blob(
        group.chunks.map((c) => c.blob),
        { type: localSession.mimeType }
      );
      const etag = await putPartDirect(uploadUrl, body);

      await apiClient.ackPart(localSession.remoteUuid, {
        part_number: partNumber,
        etag,
        size_bytes: group.size,
        duration_seconds: localSession.durationSeconds,
      });

      partsMap.set(partNumber, {
        part_number: partNumber,
        etag,
        size_bytes: group.size,
      });

      const idsToDelete = group.chunks
        .map((c) => c.id)
        .filter((id): id is number => typeof id === 'number');
      await store.deleteChunksByIds(idsToDelete);

      localSession = {
        ...localSession,
        nextPartNumber: nextPart,
        uploadedParts: Array.from(partsMap.values()).sort((a, b) => a.part_number - b.part_number),
        updatedAt: Date.now(),
      };
      await store.saveSession(localSession);
    }

    onProgress?.(92, 'Consolidando arquivo no armazenamento...');
    const finalParts = Array.from(partsMap.values()).sort((a, b) => a.part_number - b.part_number);
    if (finalParts.length === 0) {
      throw new Error('Não há partes enviadas nem chunks locais suficientes para recuperar esta gravação.');
    }

    const completed = await apiClient.completeSession(localSession.remoteUuid, {
      duration_seconds: Math.max(1, localSession.durationSeconds || 1),
      title: localSession.originalName,
      activity_id: localSession.activityId ?? undefined,
      parts: finalParts,
    });

    await store.deleteSession(localSession.localId);
    onProgress?.(100, 'Gravação recuperada!');
    return completed;
  }
}
