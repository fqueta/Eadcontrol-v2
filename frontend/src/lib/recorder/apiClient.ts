import api from '@/lib/axios';
import type { ShareTokenResult } from '@/types/media';
import type {
  CompletedRecordingResult,
  PresignedPartDto,
  RecorderApiClient,
  RecorderContextResponse,
  RecordingMode,
  RecordingQuality,
  RecordingSessionDto,
  TranscodeStatusDto,
  UploadedPartRecord,
} from './types';

/**
 * Implementação web do RecorderApiClient usando a instância Axios multi-tenant do EADControl.
 */
export class EadControlWebApiClient implements RecorderApiClient {
  async getContext(): Promise<RecorderContextResponse> {
    const res = await api.get('/recordings/context');
    return res.data?.data ?? res.data;
  }

  async listPendingSessions(): Promise<RecordingSessionDto[]> {
    const res = await api.get('/recordings/sessions/pending');
    return res.data?.data ?? [];
  }

  async initiateSession(payload: {
    filename?: string;
    title?: string;
    mime_type: string;
    mode: RecordingMode;
    source?: 'web' | 'chrome_extension';
    quality?: RecordingQuality;
    activity_id?: number;
  }): Promise<RecordingSessionDto> {
    const res = await api.post('/recordings/sessions', payload);
    return res.data?.data ?? res.data;
  }

  async presignParts(uuid: string, partNumbers: number[]): Promise<PresignedPartDto[]> {
    const res = await api.post(`/recordings/sessions/${uuid}/parts/presign`, {
      part_numbers: partNumbers,
    });
    return res.data?.data?.parts ?? [];
  }

  async ackPart(
    uuid: string,
    part: {
      part_number: number;
      etag: string;
      size_bytes: number;
      duration_seconds?: number;
    }
  ): Promise<RecordingSessionDto> {
    const res = await api.post(`/recordings/sessions/${uuid}/parts/ack`, part);
    return res.data?.data ?? res.data;
  }

  async completeSession(
    uuid: string,
    payload: {
      duration_seconds: number;
      title?: string;
      activity_id?: number;
      parts?: UploadedPartRecord[];
    }
  ): Promise<CompletedRecordingResult> {
    const res = await api.post(`/recordings/sessions/${uuid}/complete`, payload);
    const data = res.data?.data ?? res.data;
    return {
      session: data?.session,
      mediaFile: data?.media_file,
      alreadyCompleted: Boolean(res.data?.already_completed),
    };
  }

  async abortSession(uuid: string): Promise<void> {
    await api.delete(`/recordings/sessions/${uuid}`);
  }

  async generateShareToken(
    mediaFileId: number,
    options?: { expires_hours?: number; allowed_domains?: string[] }
  ): Promise<ShareTokenResult> {
    const res = await api.post(`/media-files/${mediaFileId}/share`, options ?? {});
    return res.data;
  }

  async checkTranscodeStatus(pathOrUrl: string): Promise<TranscodeStatusDto> {
    const res = await api.get('/integrations/media/transcode/status', {
      params: { path: pathOrUrl, url: pathOrUrl },
    });
    return res.data;
  }

  async presignSingleUpload(filename: string, mimeType: string) {
    const res = await api.post('/integrations/r2/presign', {
      filename,
      mime_type: mimeType,
      content_type: mimeType,
      folder: 'videos',
    });
    const d = res.data?.data || res.data;
    return {
      upload_url: d.upload_url,
      public_url: d.public_url,
      path: d.path,
      media_file_id: res.data?.media_file_id ?? null,
    };
  }

  async requestTranscode(payload: {
    path: string;
    activity_id?: number;
    media_file_id?: number;
    duration_hint?: number;
  }): Promise<void> {
    await api.post('/integrations/media/transcode', payload);
  }
}
