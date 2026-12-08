import type { CameraBubblePosition, CameraBubbleSize, RecordingQuality } from './types';

export interface CanvasCompositorOptions {
  screenStream: MediaStream;
  cameraStream: MediaStream | null;
  quality: RecordingQuality;
  bubblePosition: CameraBubblePosition;
  bubbleSize: CameraBubbleSize;
  mirrorCamera?: boolean;
  fps?: number;
}

/**
 * Compõe a captura de tela com a bolha circular da webcam usando timer em Web Worker.
 * Evita o throttling (~1 FPS) que o navegador aplica em requestAnimationFrame quando a aba fica em segundo plano.
 */
export class CanvasCompositor {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private screenVideo: HTMLVideoElement;
  private cameraVideo: HTMLVideoElement | null = null;
  private worker: Worker | null = null;
  private workerUrl: string | null = null;
  private fallbackTimer: number | null = null;
  private outputStream: MediaStream | null = null;

  private bubblePosition: CameraBubblePosition;
  private bubbleSize: CameraBubbleSize;
  private mirrorCamera: boolean;
  private maxWidth: number;
  private maxHeight: number;
  private fps: number;
  private paused = false;
  private disposed = false;

  constructor(options: CanvasCompositorOptions) {
    this.bubblePosition = options.bubblePosition;
    this.bubbleSize = options.bubbleSize;
    this.mirrorCamera = options.mirrorCamera ?? true;
    this.fps = options.fps ?? 30;
    this.maxWidth = options.quality === '1080p' ? 1920 : 1280;
    this.maxHeight = options.quality === '1080p' ? 1080 : 720;

    this.canvas = document.createElement('canvas');
    const initialDims = this.computeTargetDimensions(
      options.screenStream.getVideoTracks()[0]?.getSettings().width || this.maxWidth,
      options.screenStream.getVideoTracks()[0]?.getSettings().height || this.maxHeight
    );
    this.canvas.width = initialDims.width;
    this.canvas.height = initialDims.height;

    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Não foi possível inicializar o contexto 2D do canvas para gravação.');
    }
    this.ctx = ctx;

    this.screenVideo = this.createHiddenVideo(options.screenStream);
    if (options.cameraStream && options.cameraStream.getVideoTracks().length > 0) {
      this.cameraVideo = this.createHiddenVideo(options.cameraStream);
    }
  }

  async start(): Promise<MediaStream> {
    await this.waitVideoReady(this.screenVideo);
    if (this.cameraVideo) {
      await this.waitVideoReady(this.cameraVideo).catch(() => {});
    }

    if (this.screenVideo.videoWidth > 0 && this.screenVideo.videoHeight > 0) {
      const dims = this.computeTargetDimensions(this.screenVideo.videoWidth, this.screenVideo.videoHeight);
      this.canvas.width = dims.width;
      this.canvas.height = dims.height;
    }

    this.drawFrame();
    this.startWorkerLoop();

    this.outputStream = this.canvas.captureStream(this.fps);
    return this.outputStream;
  }

  updateBubble(options: { position?: CameraBubblePosition; size?: CameraBubbleSize; mirrorCamera?: boolean }): void {
    if (options.position) this.bubblePosition = options.position;
    if (options.size) this.bubbleSize = options.size;
    if (typeof options.mirrorCamera === 'boolean') this.mirrorCamera = options.mirrorCamera;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  private startWorkerLoop(): void {
    const intervalMs = Math.max(16, Math.round(1000 / this.fps));

    try {
      const workerSource = `
        let timer = null;
        self.onmessage = function(e) {
          if (e.data && e.data.type === 'start') {
            if (timer) clearInterval(timer);
            timer = setInterval(function() { self.postMessage('tick'); }, e.data.intervalMs || 33);
          } else if (e.data && e.data.type === 'stop') {
            if (timer) clearInterval(timer);
            timer = null;
          }
        };
      `;
      const blob = new Blob([workerSource], { type: 'application/javascript' });
      this.workerUrl = URL.createObjectURL(blob);
      this.worker = new Worker(this.workerUrl);
      this.worker.onmessage = () => {
        if (!this.disposed && !this.paused) {
          this.drawFrame();
        }
      };
      this.worker.postMessage({ type: 'start', intervalMs });
    } catch {
      this.fallbackTimer = window.setInterval(() => {
        if (!this.disposed && !this.paused) {
          this.drawFrame();
        }
      }, intervalMs);
    }
  }

  private drawFrame(): void {
    const { width, height } = this.canvas;
    const ctx = this.ctx;

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    if (this.screenVideo.readyState >= 2 && this.screenVideo.videoWidth > 0) {
      const vw = this.screenVideo.videoWidth;
      const vh = this.screenVideo.videoHeight;
      const scale = Math.min(width / vw, height / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;
      ctx.drawImage(this.screenVideo, dx, dy, dw, dh);
    }

    if (this.cameraVideo && this.cameraVideo.readyState >= 2 && this.cameraVideo.videoWidth > 0) {
      this.drawCameraBubble(ctx, width, height, this.cameraVideo);
    }
  }

  private drawCameraBubble(
    ctx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
    camVideo: HTMLVideoElement
  ): void {
    const ratio = this.bubbleSize === 'sm' ? 0.14 : this.bubbleSize === 'lg' ? 0.25 : 0.19;
    const diameter = Math.round(Math.min(canvasW, canvasH) * ratio);
    const radius = diameter / 2;
    const margin = Math.max(18, Math.round(canvasW * 0.02));

    let cx = canvasW - margin - radius;
    let cy = canvasH - margin - radius;

    if (this.bubblePosition === 'bottom-left') {
      cx = margin + radius;
      cy = canvasH - margin - radius;
    } else if (this.bubblePosition === 'top-right') {
      cx = canvasW - margin - radius;
      cy = margin + radius;
    } else if (this.bubblePosition === 'top-left') {
      cx = margin + radius;
      cy = margin + radius;
    }

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    const cw = camVideo.videoWidth;
    const ch = camVideo.videoHeight;
    const coverScale = Math.max(diameter / cw, diameter / ch);
    const sw = cw * coverScale;
    const sh = ch * coverScale;

    if (this.mirrorCamera) {
      ctx.translate(cx, cy);
      ctx.scale(-1, 1);
      ctx.drawImage(camVideo, -sw / 2, -sh / 2, sw, sh);
    } else {
      ctx.drawImage(camVideo, cx - sw / 2, cy - sh / 2, sw, sh);
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.stroke();
    ctx.restore();
  }

  private computeTargetDimensions(sourceW: number, sourceH: number): { width: number; height: number } {
    const sw = Math.max(320, sourceW || this.maxWidth);
    const sh = Math.max(240, sourceH || this.maxHeight);
    const scale = Math.min(1, this.maxWidth / sw, this.maxHeight / sh);
    const w = Math.max(2, Math.round(sw * scale) & ~1);
    const h = Math.max(2, Math.round(sh * scale) & ~1);
    return { width: w, height: h };
  }

  private createHiddenVideo(stream: MediaStream): HTMLVideoElement {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.play().catch(() => {});
    return video;
  }

  private waitVideoReady(video: HTMLVideoElement): Promise<void> {
    if (video.readyState >= 2 && video.videoWidth > 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => {
        video.removeEventListener('loadeddata', done);
        video.removeEventListener('canplay', done);
        resolve();
      };
      video.addEventListener('loadeddata', done);
      video.addEventListener('canplay', done);
      setTimeout(done, 1500);
    });
  }

  dispose(): void {
    this.disposed = true;

    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'stop' });
        this.worker.terminate();
      } catch {
        // ignora
      }
      this.worker = null;
    }

    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }

    if (this.fallbackTimer !== null) {
      clearInterval(this.fallbackTimer);
      this.fallbackTimer = null;
    }

    if (this.outputStream) {
      this.outputStream.getTracks().forEach((t) => t.stop());
      this.outputStream = null;
    }

    this.screenVideo.pause();
    this.screenVideo.srcObject = null;
    if (this.cameraVideo) {
      this.cameraVideo.pause();
      this.cameraVideo.srcObject = null;
      this.cameraVideo = null;
    }
  }
}
