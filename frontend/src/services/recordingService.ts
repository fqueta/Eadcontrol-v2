import { EadControlWebApiClient } from '@/lib/recorder/apiClient';
import { IndexedDbChunkStore } from '@/lib/recorder/indexedDbBuffer';
import { MultipartStreamingUploadStrategy } from '@/lib/recorder/strategies/upload/MultipartStreamingUploadStrategy';
import type {
  CompletedRecordingResult,
  PendingLocalSession,
  RecordingMode,
  RecordingSessionDto,
} from '@/lib/recorder/types';

export const recordingApiClient = new EadControlWebApiClient();

export interface RecoverableRecording {
  key: string;
  remoteUuid: string;
  originalName: string;
  mode: RecordingMode;
  durationSeconds: number;
  uploadedBytes: number;
  localPendingBytes: number;
  localChunksCount: number;
  updatedAt: number;
  localSession: PendingLocalSession | null;
  remoteSession: RecordingSessionDto | null;
}

export function formatRecorderBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 1 : 0)} ${units[i]}`;
}

export function formatRecorderDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/**
 * Combina sessões locais no IndexedDB com sessões pendentes no servidor para recuperação pós-queda.
 */
export async function listRecoverableRecordings(): Promise<RecoverableRecording[]> {
  const store = new IndexedDbChunkStore();
  await store.clearCompletedOrStale().catch(() => {});

  const [localSessions, remoteSessions] = await Promise.all([
    store.listSessions().catch(() => [] as PendingLocalSession[]),
    recordingApiClient.listPendingSessions().catch(() => [] as RecordingSessionDto[]),
  ]);

  const remoteByUuid = new Map<string, RecordingSessionDto>();
  for (const r of remoteSessions) {
    remoteByUuid.set(r.uuid, r);
  }

  const results: RecoverableRecording[] = [];
  const seenUuids = new Set<string>();

  for (const local of localSessions) {
    if (local.status !== 'recording' && local.status !== 'recovering') continue;
    const chunks = await store.getSessionChunks(local.localId).catch(() => []);
    const localPendingBytes = chunks.reduce((acc, c) => acc + (c.size || 0), 0);
    const remote = remoteByUuid.get(local.remoteUuid) ?? null;

    const uploadedBytes = Math.max(local.uploadedBytes || 0, remote?.total_bytes || 0);
    const hasUploadedParts = (local.uploadedParts?.length || 0) > 0 || (remote?.parts_count || 0) > 0;

    if (localPendingBytes === 0 && !hasUploadedParts) {
      await store.deleteSession(local.localId).catch(() => {});
      continue;
    }

    // Se o servidor já marcou como concluído ou abortado, limpa cache local
    if (remote && (remote.status === 'completed' || remote.status === 'aborted' || remote.status === 'expired')) {
      await store.deleteSession(local.localId).catch(() => {});
      continue;
    }

    seenUuids.add(local.remoteUuid);
    results.push({
      key: local.localId,
      remoteUuid: local.remoteUuid,
      originalName: local.originalName || remote?.original_name || 'Gravação sem título',
      mode: local.mode,
      durationSeconds: Math.max(local.durationSeconds || 0, remote?.duration_seconds || 0),
      uploadedBytes,
      localPendingBytes,
      localChunksCount: chunks.length,
      updatedAt: local.updatedAt,
      localSession: local,
      remoteSession: remote,
    });
  }

  for (const remote of remoteSessions) {
    if (seenUuids.has(remote.uuid)) continue;
    if ((remote.parts_count || 0) === 0) continue;

    results.push({
      key: `remote_${remote.uuid}`,
      remoteUuid: remote.uuid,
      originalName: remote.original_name || 'Gravação interrompida',
      mode: remote.mode,
      durationSeconds: remote.duration_seconds || 0,
      uploadedBytes: remote.total_bytes || 0,
      localPendingBytes: 0,
      localChunksCount: 0,
      updatedAt: remote.updated_at ? Date.parse(remote.updated_at) : Date.now(),
      localSession: null,
      remoteSession: remote,
    });
  }

  results.sort((a, b) => b.updatedAt - a.updatedAt);
  return results;
}

export async function recoverPendingRecording(
  item: RecoverableRecording,
  onProgress?: (percent: number, label: string) => void
): Promise<CompletedRecordingResult> {
  if (item.localSession) {
    // Mescla eventuais partes já conhecidas pelo servidor na sessão local
    const mergedLocal: PendingLocalSession = {
      ...item.localSession,
      uploadedParts:
        (item.remoteSession?.parts?.length || 0) > (item.localSession.uploadedParts?.length || 0)
          ? item.remoteSession!.parts!
          : item.localSession.uploadedParts,
    };
    return await MultipartStreamingUploadStrategy.recoverPendingSession(
      mergedLocal,
      recordingApiClient,
      onProgress
    );
  }

  if (item.remoteSession && (item.remoteSession.parts?.length || item.remoteSession.parts_count) > 0) {
    onProgress?.(65, 'Consolidando partes já enviadas ao armazenamento...');
    const completed = await recordingApiClient.completeSession(item.remoteUuid, {
      duration_seconds: Math.max(1, item.durationSeconds || 1),
      title: item.originalName,
      activity_id: item.remoteSession.activity_id ?? undefined,
      parts: item.remoteSession.parts,
    });
    onProgress?.(100, 'Gravação recuperada!');
    return completed;
  }

  throw new Error('Não há partes locais ou remotas suficientes para recuperar esta gravação.');
}

export async function discardPendingRecording(item: RecoverableRecording): Promise<void> {
  const store = new IndexedDbChunkStore();
  await recordingApiClient.abortSession(item.remoteUuid).catch(() => {});
  if (item.localSession) {
    await store.deleteSession(item.localSession.localId).catch(() => {});
  }
}
