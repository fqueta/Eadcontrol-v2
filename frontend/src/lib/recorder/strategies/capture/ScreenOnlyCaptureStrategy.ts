import { AudioMixer } from '../../audioMixer';
import type { RecordingConfig } from '../../types';
import type { AcquiredCapture, CaptureStrategy } from './CaptureStrategy';

async function acquireMicrophone(config: RecordingConfig): Promise<MediaStream | null> {
  if (!config.captureMic) return null;

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: config.audioDeviceId ? { exact: config.audioDeviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch {
    return null;
  }
}

/**
 * Estratégia Somente Tela: captura getDisplayMedia direto sem composição em canvas,
 * reduzindo uso de CPU/bateria durante aulas longas.
 */
export class ScreenOnlyCaptureStrategy implements CaptureStrategy {
  readonly mode = 'screen' as const;

  async acquire(config: RecordingConfig): Promise<AcquiredCapture> {
    const maxW = config.quality === '1080p' ? 1920 : 1280;
    const maxH = config.quality === '1080p' ? 1080 : 720;

    const micStream = await acquireMicrophone(config);

    let screenStream: MediaStream;
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 30 },
          width: { ideal: maxW },
          height: { ideal: maxH },
        },
        audio: config.captureSystemAudio,
      });
    } catch (err) {
      micStream?.getTracks().forEach((t) => t.stop());
      throw err;
    }

    const audioMixer = new AudioMixer(micStream, screenStream);
    const mixedAudioTrack = audioMixer.getOutputTrack();

    const recordingTracks: MediaStreamTrack[] = [...screenStream.getVideoTracks()];
    if (mixedAudioTrack) {
      recordingTracks.push(mixedAudioTrack);
    }
    const recordingStream = new MediaStream(recordingTracks);

    const stopCallbacks: Array<() => void> = [];
    const screenVideoTrack = screenStream.getVideoTracks()[0];
    if (screenVideoTrack) {
      screenVideoTrack.addEventListener('ended', () => {
        stopCallbacks.forEach((cb) => cb());
      });
    }

    return {
      recordingStream,
      previewStream: screenStream,
      screenStream,
      cameraStream: null,
      audioMixer,
      onSystemStop: (cb) => stopCallbacks.push(cb),
      cleanup: () => {
        audioMixer.dispose();
        screenStream.getTracks().forEach((t) => t.stop());
        micStream?.getTracks().forEach((t) => t.stop());
      },
    };
  }
}
