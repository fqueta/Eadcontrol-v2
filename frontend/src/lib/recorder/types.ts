import type { MediaFile, ShareTokenResult } from '@/types/media';

export type RecordingMode = 'screen' | 'camera' | 'screen_camera';
export type RecordingQuality = '720p' | '1080p';
export type CameraBubblePosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export type CameraBubbleSize = 'sm' | 'md' | 'lg';
export type RecorderState =
  | 'idle'
  | 'setup'
  | 'countdown'
  | 'recording'
  | 'paused'
  | 'finalizing'
  | 'completed'
  | 'error';

export interface RecordingConfig {
  mode: RecordingMode;
  quality: RecordingQuality;
  title?: string;
  activityId?: number;
  source?: 'web' | 'chrome_extension';
  audioDeviceId?: string;
  videoDeviceId?: string;
  captureMic: boolean;
  captureSystemAudio: boolean;
  bubblePosition: CameraBubblePosition;
  bubbleSize: CameraBubbleSize;
  mirrorCamera?: boolean;
  uploadStrategy?: 'multipart' | 'single';
}

export interface UploadProgress {
  uploadedBytes: number;
  bufferedBytes: number;
  totalRecordedBytes: number;
  partsUploaded: number;
  partsInFlight: number;
  isOffline: boolean;
  lastError?: string | null;
}

export interface UploadedPartRecord {
  part_number: number;
  etag: string;
  size_bytes: number;
}

export interface PendingLocalSession {
  localId: string;
  remoteUuid: string;
  uploadId: string;
  storagePath: string;
  originalName: string;
  mimeType: string;
  mode: RecordingMode;
  quality: RecordingQuality;
  activityId?: number | null;
  partSizeBytes: number;
  nextPartNumber: number;
  uploadedParts: UploadedPartRecord[];
  uploadedBytes: number;
  durationSeconds: number;
  status: 'recording' | 'recovering' | 'completed' | 'aborted';
  createdAt: number;
  updatedAt: number;
}

export interface StoredChunkRecord {
  id?: number;
  sessionLocalId: string;
  seq: number;
  blob: Blob;
  size: number;
  durationSeconds: number;
  createdAt: number;
}

export interface RecorderContextResponse {
  r2_configured: boolean;
  storage_driver: string;
  tenant_id: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
  limits: {
    part_size_bytes: number;
    max_parts: number;
    max_duration_seconds: number;
    max_hls_height: number;
  };
}

export interface RecordingSessionDto {
  id: number;
  uuid: string;
  upload_id: string;
  storage_driver: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  mode: RecordingMode;
  source: string;
  activity_id?: number | null;
  media_file_id?: number | null;
  status: string;
  parts_count: number;
  parts?: UploadedPartRecord[];
  total_bytes: number;
  duration_seconds: number;
  expires_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface PresignedPartDto {
  part_number: number;
  upload_url: string;
  expires_in_minutes: number;
}

export interface CompletedRecordingResult {
  session?: RecordingSessionDto;
  mediaFile: MediaFile;
  alreadyCompleted?: boolean;
}

export interface TranscodeStatusDto {
  status: 'pending' | 'processing' | 'ready' | 'failed' | string;
  master_url?: string;
  thumbnail_url?: string;
  duration?: number;
  error?: string;
}

/**
 * Contrato agnóstico de API (compartilhado entre Web App e futura Extensão Chrome MV3).
 */
export interface RecorderApiClient {
  getContext(): Promise<RecorderContextResponse>;
  listPendingSessions(): Promise<RecordingSessionDto[]>;
  initiateSession(payload: {
    filename?: string;
    title?: string;
    mime_type: string;
    mode: RecordingMode;
    source?: 'web' | 'chrome_extension';
    quality?: RecordingQuality;
    activity_id?: number;
  }): Promise<RecordingSessionDto>;
  presignParts(uuid: string, partNumbers: number[]): Promise<PresignedPartDto[]>;
  ackPart(
    uuid: string,
    part: {
      part_number: number;
      etag: string;
      size_bytes: number;
      duration_seconds?: number;
    }
  ): Promise<RecordingSessionDto>;
  completeSession(
    uuid: string,
    payload: {
      duration_seconds: number;
      title?: string;
      activity_id?: number;
      parts?: UploadedPartRecord[];
    }
  ): Promise<CompletedRecordingResult>;
  abortSession(uuid: string): Promise<void>;
  generateShareToken(
    mediaFileId: number,
    options?: { expires_hours?: number; allowed_domains?: string[] }
  ): Promise<ShareTokenResult>;
  checkTranscodeStatus(pathOrUrl: string): Promise<TranscodeStatusDto>;
  presignSingleUpload?(
    filename: string,
    mimeType: string
  ): Promise<{ upload_url: string; public_url: string; path: string; media_file_id?: number | null }>;
  requestTranscode?(payload: {
    path: string;
    activity_id?: number;
    media_file_id?: number;
    duration_hint?: number;
  }): Promise<void>;
}

export interface EngineSnapshot {
  state: RecorderState;
  elapsedSeconds: number;
  countdownValue: number;
  micLevel: number;
  micMuted: boolean;
  uploadProgress: UploadProgress;
  previewStream: MediaStream | null;
  cameraStream: MediaStream | null;
  completedResult: CompletedRecordingResult | null;
  error: string | null;
  codecLabel: string;
}

export interface DocumentPictureInPictureApi {
  window: Window | null;
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}
