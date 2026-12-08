/**
 * Mixa microfone e áudio da aba/sistema em uma única faixa de áudio via Web Audio API,
 * expondo também medição de nível de entrada (VU meter) e controle de mudo.
 */
export class AudioMixer {
  private audioCtx: AudioContext | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private micGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null;
  private micMuted = false;
  private sources: MediaStreamAudioSourceNode[] = [];

  constructor(micStream: MediaStream | null, systemStream: MediaStream | null) {
    const micAudioTracks = micStream?.getAudioTracks() ?? [];
    const sysAudioTracks = systemStream?.getAudioTracks() ?? [];

    if (micAudioTracks.length === 0 && sysAudioTracks.length === 0) {
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }

    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    this.destination = this.audioCtx.createMediaStreamAudioDestination();

    if (micAudioTracks.length > 0 && micStream) {
      const micSource = this.audioCtx.createMediaStreamSource(new MediaStream([micAudioTracks[0]]));
      this.micGain = this.audioCtx.createGain();
      this.micGain.gain.value = 1;

      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.6;
      this.freqBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      micSource.connect(this.analyser);
      micSource.connect(this.micGain);
      this.micGain.connect(this.destination);
      this.sources.push(micSource);
    }

    if (sysAudioTracks.length > 0 && systemStream) {
      const sysSource = this.audioCtx.createMediaStreamSource(new MediaStream([sysAudioTracks[0]]));
      const sysGain = this.audioCtx.createGain();
      sysGain.gain.value = 1;
      sysSource.connect(sysGain);
      sysGain.connect(this.destination);
      this.sources.push(sysSource);
    }
  }

  getOutputTrack(): MediaStreamTrack | null {
    const tracks = this.destination?.stream.getAudioTracks() ?? [];
    return tracks[0] ?? null;
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
    if (this.micGain && this.audioCtx) {
      this.micGain.gain.setTargetAtTime(muted ? 0 : 1, this.audioCtx.currentTime, 0.015);
    }
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  /**
   * Retorna nível normalizado do microfone entre 0 e 1 para feedback visual.
   */
  getMicLevel(): number {
    if (!this.analyser || !this.freqBuffer) {
      return 0;
    }

    this.analyser.getByteFrequencyData(this.freqBuffer);
    let sum = 0;
    for (let i = 0; i < this.freqBuffer.length; i++) {
      sum += this.freqBuffer[i];
    }
    const avg = sum / (this.freqBuffer.length * 255);
    return Math.min(1, avg * 2.4);
  }

  dispose(): void {
    for (const src of this.sources) {
      try {
        src.disconnect();
      } catch {
        // ignora
      }
    }
    this.sources = [];
    this.analyser = null;
    this.micGain = null;
    this.destination = null;

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
