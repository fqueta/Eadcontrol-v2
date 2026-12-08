import type { RecorderApiClient } from '../../types';
import { MultipartStreamingUploadStrategy } from './MultipartStreamingUploadStrategy';
import { SinglePutUploadStrategy } from './SinglePutUploadStrategy';
import type { UploadStrategy } from './UploadStrategy';

export class UploadStrategyFactory {
  static create(type: 'multipart' | 'single', apiClient: RecorderApiClient): UploadStrategy {
    if (type === 'single') {
      return new SinglePutUploadStrategy(apiClient);
    }
    return new MultipartStreamingUploadStrategy(apiClient);
  }
}
