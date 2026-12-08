import { AudioMixer } from '../../audioMixer';
import type { RecordingConfig } from '../../types';
import type { AcquiredCapture, CaptureStrategy } from './CaptureStrategy';

/**
 * Estratégia Somente Câmera: captura webcam + microfone direto sem canvas.
 */
export class CameraOnlyCaptureStrategy implements CaptureStrategy {
  readonly mode = 'camera' as const;

  async acquire(config: RecordingConfig): Promise<AcquiredCapture> {
    const maxW = config.quality === '1080p' ? 1920 : 1280;
    const maxH = config.quality === '1080p' ? 1080 : 720;

    const cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: config.videoDeviceId ? { exact: config.videoDeviceId } : undefined,
        width: { ideal: maxW },
        height: { ideal: maxH },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: config.captureMic
        ? {
            deviceId: config.audioDeviceId ? { exact: config.audioDeviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }
        : false,
    });

    const audioMixer = new AudioMixer(cameraStream, null);
    const mixedAudioTrack = audioMixer.getOutputTrack();

    const recordingTracks: MediaStreamTrack[] = [...cameraStream.getVideoTracks()];
    if (mixedAudioTrack) {
      recordingTracks.push(mixedAudioTrack);
    }

    const recordingStream = new MediaStream(recordingTracks);
    const stopCallbacks: Array<() => void> = [];
    const camTrack = cameraStream.getVideoTracks()[0];
    if (camTrack) {
      camTrack.addEventListener('ended', () => {
        stopCallbacks.forEach((cb) => cb());
      });
    }

    return {
      recordingStream,
      previewStream: cameraStream,
      cameraStream,
      screenStream: null,
      audioMixer,
      onSystemStop: (cb) => stopCallbacks.push(cb),
      cleanup: () => {
        audioMixer.dispose();
        cameraStream.getTracks().forEach((t) => t.stop());
      },
    };
  }
}
