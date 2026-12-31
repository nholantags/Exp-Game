/** Small synthesized sounds, so the game needs no audio files yet. */
export class Sound {
  on = true;
  private ctx: AudioContext | null = null;
  private noise!: AudioBuffer;
  private last: Record<string, number> = {};

  /** Browsers only allow audio after a tap. */
  wake() {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      void this.ctx.resume();
    } catch { this.on = false; }
  }
  private ready(name: string, gap: number) {
    const c = this.ctx;
    if (!this.on || !c || c.state !== 'running' || c.currentTime - (this.last[name] ?? -9) < gap) return null;
    this.last[name] = c.currentTime;
    return c;
  }
  private hiss(name: string, gap: number, type: BiquadFilterType, from: number, to: number, len: number, vol: number) {
    const c = this.ready(name, gap);
    if (!c) return;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    src.buffer = this.noise; f.type = type;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t, Math.random() * 0.4, len);
  }
  private tone(name: string, gap: number, type: OscillatorType, notes: number[], len: number, vol: number) {
    const c = this.ready(name, gap);
    if (!c) return;
    notes.forEach((hz, k) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + k * len;
      o.type = type; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz * 0.85, t + len);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + len);
    });
  }
  shot() { this.hiss('shot', 0.05, 'bandpass', 2400, 500, 0.09, 0.16); }
  crack() { this.hiss('crack', 0.1, 'highpass', 1800, 300, 0.35, 0.3); }
  thump() { this.hiss('thump', 0.1, 'lowpass', 420, 60, 0.3, 0.6); }
  blast() { this.hiss('blast', 0.05, 'lowpass', 900, 50, 0.9, 0.6); }
  squish() { this.hiss('squish', 0.08, 'bandpass', 900, 200, 0.14, 0.14); }
  crash() { this.hiss('crash', 0.1, 'lowpass', 1500, 120, 0.4, 0.3); }
  land() { this.hiss('land', 0.2, 'lowpass', 500, 60, 0.7, 0.4); }
  supply() { this.tone('supply', 0.3, 'triangle', [520, 780], 0.09, 0.1); }
  wave() { this.tone('wave', 1, 'sawtooth', [150, 110], 0.28, 0.06); }
  down() { this.tone('down', 0.5, 'square', [330, 247, 165], 0.16, 0.07); }
  order() { this.tone('order', 0.04, 'triangle', [640], 0.05, 0.07); }
}
