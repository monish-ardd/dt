/**
 * Dedicated Web Audio API synthesizer for realistic RC522 RFID hardware scanner effects.
 * Kept strictly separate from alertAudio so future physical buzzer/hardware drivers
 * can swap or supplement audio feedback cleanly.
 */
class ScannerAudioEngine {
  private ctx: AudioContext | null = null;
  private unlocked = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  public isUnlocked(): boolean {
    return this.unlocked && this.ctx?.state === 'running';
  }

  public async unlock(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.015);
      this.unlocked = ctx.state === 'running';
      return this.unlocked;
    } catch {
      return false;
    }
  }

  private async getPlayableContext(muted: boolean, volume: number): Promise<AudioContext | null> {
    if (muted || volume <= 0) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return null;
      }
    }
    if (ctx.state !== 'running') return null;
    this.unlocked = true;
    return ctx;
  }

  /**
   * Subtle 13.56 MHz RF reader activation chirp when a scan begins.
   */
  public async playScanStart(options: { muted: boolean; volume: number }): Promise<void> {
    const ctx = await this.getPlayableContext(options.muted, options.volume);
    if (!ctx) return;

    const now = ctx.currentTime + 0.01;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const vol = Math.max(0.05, Math.min(1, options.volume)) * 0.22;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1620, now);
    osc.frequency.exponentialRampToValueAtTime(2040, now + 0.065);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  /**
   * Crisp dual-tone ascending hardware confirmation beep for VERIFIED credential.
   */
  public async playVerifiedBeep(options: { muted: boolean; volume: number }): Promise<void> {
    const ctx = await this.getPlayableContext(options.muted, options.volume);
    if (!ctx) return;

    const vol = Math.max(0.05, Math.min(1, options.volume)) * 0.35;
    const tones: Array<{ offset: number; dur: number; freq: number }> = [
      { offset: 0.01, dur: 0.095, freq: 1480 },
      { offset: 0.125, dur: 0.16, freq: 1975.53 },
    ];

    for (const t of tones) {
      const t0 = ctx.currentTime + t.offset;
      const t1 = t0 + t.dur;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(t.freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      gain.gain.setValueAtTime(vol * 0.85, t1 - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t1);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.015);
    }
  }

  /**
   * Short, unmistakable hardware error/warning double-beep when NOT VERIFIED appears.
   */
  public async playErrorBeep(options: { muted: boolean; volume: number }): Promise<void> {
    const ctx = await this.getPlayableContext(options.muted, options.volume);
    if (!ctx) return;

    const vol = Math.max(0.05, Math.min(1, options.volume)) * 0.38;
    const tones: Array<{ offset: number; dur: number; freq: number }> = [
      { offset: 0.01, dur: 0.14, freq: 440 },
      { offset: 0.18, dur: 0.2, freq: 311.13 },
    ];

    for (const t of tones) {
      const t0 = ctx.currentTime + t.offset;
      const t1 = t0 + t.dur;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(t.freq, t0);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      gain.gain.setValueAtTime(vol * 0.9, t1 - 0.035);
      gain.gain.exponentialRampToValueAtTime(0.001, t1);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.02);
    }
  }

  /**
   * Distinct boarding confirmation chime played only when actual boarding is confirmed.
   */
  public async playBoardingConfirmed(options: { muted: boolean; volume: number }): Promise<void> {
    const ctx = await this.getPlayableContext(options.muted, options.volume);
    if (!ctx) return;

    const vol = Math.max(0.05, Math.min(1, options.volume)) * 0.3;
    const freqs = [1046.5, 1318.51, 1567.98];
    freqs.forEach((freq, idx) => {
      const t0 = ctx.currentTime + 0.01 + idx * 0.095;
      const t1 = t0 + 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t1);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.015);
    });
  }
}

export const scannerAudio = new ScannerAudioEngine();
