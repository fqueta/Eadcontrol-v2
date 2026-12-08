import type { RecordingMode } from '../../types';
import { CameraOnlyCaptureStrategy } from './CameraOnlyCaptureStrategy';
import type { CaptureStrategy } from './CaptureStrategy';
import { ScreenOnlyCaptureStrategy } from './ScreenOnlyCaptureStrategy';
import { ScreenWithCameraCaptureStrategy } from './ScreenWithCameraCaptureStrategy';

export class CaptureStrategyFactory {
  static create(mode: RecordingMode): CaptureStrategy {
    switch (mode) {
      case 'screen':
        return new ScreenOnlyCaptureStrategy();
      case 'camera':
        return new CameraOnlyCaptureStrategy();
      case 'screen_camera':
      default:
        return new ScreenWithCameraCaptureStrategy();
    }
  }
}
