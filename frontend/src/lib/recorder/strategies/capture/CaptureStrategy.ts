import type { AudioMixer } from '../../audioMixer';
import type { CameraBubblePosition, CameraBubbleSize, RecordingConfig, RecordingMode } from '../../types';

export interface AcquiredCapture {
  recordingStream: MediaStream;
  previewStream: MediaStream;
  cameraStream?: MediaStream | null;
  screenStream?: MediaStream | null;
  audioMixer: AudioMixer;
  updateBubble?: (options: {
    position?: CameraBubblePosition;
    size?: CameraBubbleSize;
    mirrorCamera?: boolean;
  }) => void;
  setPaused?: (paused: boolean) => void;
  onSystemStop: (cb: () => void) => void;
  cleanup: () => void;
}

export interface CaptureStrategy {
  readonly mode: RecordingMode;
  acquire(config: RecordingConfig): Promise<AcquiredCapture>;
}
