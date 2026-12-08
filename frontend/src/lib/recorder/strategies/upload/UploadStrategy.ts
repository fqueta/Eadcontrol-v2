import type {
  CompletedRecordingResult,
  RecordingConfig,
  UploadProgress,
} from '../../types';

export interface UploadStartParams {
  filename: string;
  mimeType: string;
  config: RecordingConfig;
  partSizeBytes?: number;
}

export interface UploadFinalizeParams {
  durationSeconds: number;
  title?: string;
  activityId?: number;
}

export interface UploadStrategy {
  readonly name: string;
  start(params: UploadStartParams): Promise<void>;
  appendChunk(blob: Blob, durationSeconds: number): Promise<void>;
  finalize(params: UploadFinalizeParams): Promise<CompletedRecordingResult>;
  abort(): Promise<void>;
  getProgress(): UploadProgress;
  onProgress(listener: (progress: UploadProgress) => void): () => void;
}
