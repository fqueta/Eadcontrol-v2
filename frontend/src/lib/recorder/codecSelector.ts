import type { RecordingQuality } from './types';

export interface SelectedRecordingFormat {
  mimeType: string;
  baseMimeType: 'video/mp4' | 'video/webm';
  extension: 'mp4' | 'webm';
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
  label: string;
}

const CANDIDATE_MIME_TYPES: Array<{ mimeType: string; base: 'video/mp4' | 'video/webm'; ext: 'mp4' | 'webm'; label: string }> = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', base: 'video/mp4', ext: 'mp4', label: 'MP4 (H.264 + AAC)' },
  { mimeType: 'video/mp4;codecs=avc1,mp4a', base: 'video/mp4', ext: 'mp4', label: 'MP4 (H.264 + AAC)' },
  { mimeType: 'video/mp4', base: 'video/mp4', ext: 'mp4', label: 'MP4' },
  { mimeType: 'video/webm;codecs=vp9,opus', base: 'video/webm', ext: 'webm', label: 'WebM (VP9 + Opus)' },
  { mimeType: 'video/webm;codecs=vp8,opus', base: 'video/webm', ext: 'webm', label: 'WebM (VP8 + Opus)' },
  { mimeType: 'video/webm', base: 'video/webm', ext: 'webm', label: 'WebM' },
];

/**
 * Seleciona o melhor formato suportado pelo navegador.
 * Prioriza MP4 (H.264/AAC) para ativar remux rápido no backend e cai para WebM quando necessário.
 */
export function selectBestRecordingFormat(quality: RecordingQuality = '720p'): SelectedRecordingFormat {
  const videoBitsPerSecond = quality === '1080p' ? 2_800_000 : 1_800_000;
  const audioBitsPerSecond = 128_000;

  const isSupported =
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function';

  if (isSupported) {
    for (const candidate of CANDIDATE_MIME_TYPES) {
      try {
        if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
          return {
            mimeType: candidate.mimeType,
            baseMimeType: candidate.base,
            extension: candidate.ext,
            videoBitsPerSecond,
            audioBitsPerSecond,
            label: candidate.label,
          };
        }
      } catch {
        // continua para o próximo candidato
      }
    }
  }

  return {
    mimeType: 'video/webm',
    baseMimeType: 'video/webm',
    extension: 'webm',
    videoBitsPerSecond,
    audioBitsPerSecond,
    label: 'WebM (padrão)',
  };
}
