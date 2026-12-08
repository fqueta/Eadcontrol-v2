import { AudioMixer } from '../../audioMixer';
import { CanvasCompositor } from '../../canvasCompositor';
import type { RecordingConfig } from '../../types';
import type { AcquiredCapture, CaptureStrategy } from './CaptureStrategy';

/**
 * Estratégia Tela + Câmera: captura tela e webcam, compõe em Canvas com Web Worker (30fps)
 * para manter a bolha da webcam ativa mesmo quando a aba está em segundo plano.
 */
export class ScreenWithCameraCaptureStrategy implements CaptureStrategy {
  readonly mode = 'screen_camera' as const;

  async acquire(config: RecordingConfig): Promise<AcquiredCapture> {
    const maxW = config.quality === '1080p' ? 1920 : 1280;
    const maxH = config.quality === '1080p' ? 1080 : 720;

    let cameraStream: MediaStream | null = null;
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: config.videoDeviceId ? { exact: config.videoDeviceId } : undefined,
          width: { ideal: 640 },
          height: { ideal: 480 },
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
    } catch (err) {
      if (config.captureMic) {
        cameraStream = await navigator.mediaDevices
          .getUserMedia({
            audio: {
              deviceId: config.audioDeviceId ? { exact: config.audioDeviceId } : undefined,
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          })
          .catch(() => null);
      }
      if (!cameraStream) {
        throw err;
      }
    }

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
      cameraStream?.getTracks().forEach((t) => t.stop());
      throw err;
    }

    const compositor = new CanvasCompositor({
      screenStream,
      cameraStream: cameraStream.getVideoTracks().length > 0 ? cameraStream : null,
      quality: config.quality,
      bubblePosition: config.bubblePosition,
      bubbleSize: config.bubbleSize,
      mirrorCamera: config.mirrorCamera ?? true,
      fps: 30,
    });

    const composedVideoStream = await compositor.start();
    const audioMixer = new AudioMixer(cameraStream, screenStream);
    const mixedAudioTrack = audioMixer.getOutputTrack();

    const recordingTracks: MediaStreamTrack[] = [...composedVideoStream.getVideoTracks()];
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
      previewStream: composedVideoStream,
      cameraStream,
      screenStream,
      audioMixer,
      updateBubble: (opts) => compositor.updateBubble(opts),
      setPaused: (paused) => compositor.setPaused(paused),
      onSystemStop: (cb) => stopCallbacks.push(cb),
      cleanup: () => {
        compositor.dispose();
        audioMixer.dispose();
        screenStream.getTracks().forEach((t) => t.stop());
        cameraStream?.getTracks().forEach((t) => t.stop());
      },
    };
  }
}
