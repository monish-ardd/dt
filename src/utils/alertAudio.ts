import type { NotificationPriority } from '../types';

/**
 * Synthesized 3-second Web Audio API alert sound inspired by the iconic
 * Krrish / Koi... Mil Gaya Jadoo alien computer communicating motif.
 * Separate from the physical ESP32 hardware buzzer and RFID scanner chimes.
 * Never claims audio played when blocked by browser autoplay policies.
 */
class AlertAudioEngine {
  private ctx: AudioContext | null = null;
  private unlocked = false;
  private playedNotificationIds = new Set<string>();
  private inFlightIds = new Set<string>();
  private activeTimeout: number | null = null;
  private activeMasterGain: GainNode | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  }

  public isUnlocked(): boolean {
    return this.unlocked && this.ctx?.state === 'running';
  }

  public async unlock(): Promise<{ unlocked: boolean; reason?: string }> {
    const ctx = this.ensureContext();
    if (!ctx) {
      return { unlocked: false, reason: 'Web Audio API is not supported in this browser.' };
    }
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      // Silent micro-pulse to verify audio hardware unlock inside user gesture
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.02);
      this.unlocked = ctx.state === 'running';
      return { unlocked: this.unlocked };
    } catch (err) {
      return {
        unlocked: false,
        reason: err instanceof Error ? err.message : 'Browser blocked audio context activation.',
      };
    }
  }

  public hasPlayed(notificationId: string): boolean {
    return this.playedNotificationIds.has(notificationId);
  }

  public markAlreadySeen(notificationIds: string[]): void {
    for (const id of notificationIds) {
      this.playedNotificationIds.add(id);
    }
  }

  /**
   * Plays a 3.0-second Jadoo communicating synth alert sequence.
   * Returns { played: true, durationMs: 3000 } when actually scheduled on an unlocked AudioContext.
   */
  public async playAlert(params: {
    notificationId: string;
    priority: NotificationPriority;
    volume: number; // 0 to 1
    muted: boolean;
    forceReplay?: boolean;
  }): Promise<{ played: boolean; durationMs: number; reason?: string }> {
    if (params.muted || params.volume <= 0) {
      return { played: false, durationMs: 0, reason: 'Alert sound is muted.' };
    }
    if (!params.forceReplay && (this.playedNotificationIds.has(params.notificationId) || this.inFlightIds.has(params.notificationId))) {
      return { played: false, durationMs: 0, reason: 'Notification already played.' };
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      return { played: false, durationMs: 0, reason: 'Browser audio unavailable.' };
    }

    this.inFlightIds.add(params.notificationId);
    try {
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          return {
            played: false,
            durationMs: 0,
            reason: 'Browser blocked autoplay. Click ENABLE ALERT SOUND first.',
          };
        }
      }

      if (ctx.state !== 'running') {
        return {
          played: false,
          durationMs: 0,
          reason: 'Audio permission not active. Click ENABLE ALERT SOUND.',
        };
      }

      this.unlocked = true;
      if (!params.forceReplay) {
        this.playedNotificationIds.add(params.notificationId);
      }
    } finally {
      this.inFlightIds.delete(params.notificationId);
    }

    if (this.activeTimeout) {
      window.clearTimeout(this.activeTimeout);
      this.activeTimeout = null;
    }
    if (this.activeMasterGain) {
      try {
        this.activeMasterGain.disconnect();
      } catch {
        // Ignore already-disconnected gain node
      }
      this.activeMasterGain = null;
    }

    const isUrgent = params.priority === 'critical' || params.priority === 'high';
    const totalDurationSec = 3.0;
    const totalDurationMs = 3000;
    const start = ctx.currentTime + 0.02;
    const end = start + totalDurationSec;

    const masterGain = ctx.createGain();
    const clampedVol = Math.max(0.05, Math.min(1, params.volume));
    masterGain.gain.setValueAtTime(clampedVol * 0.72, ctx.currentTime);
    masterGain.gain.setValueAtTime(clampedVol * 0.72, end - 0.12);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, end);
    masterGain.connect(ctx.destination);
    this.activeMasterGain = masterGain;

    // Subtle cosmic delay bus for the Koi... Mil Gaya alien synth shimmer
    const dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.9, start);
    dryBus.connect(masterGain);

    const delayNode = ctx.createDelay(0.5);
    delayNode.delayTime.setValueAtTime(0.145, start);
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.setValueAtTime(0.22, start);
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.setValueAtTime(isUrgent ? 3000 : 2500, start);
    const delayWet = ctx.createGain();
    delayWet.gain.setValueAtTime(0.24, start);
    delayWet.gain.setValueAtTime(0.24, end - 0.25);
    delayWet.gain.exponentialRampToValueAtTime(0.0001, end - 0.02);

    dryBus.connect(delayNode);
    delayNode.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayFilter.connect(delayWet);
    delayWet.connect(masterGain);

    // Gentle 5.4 Hz alien synth shimmer LFO shared across notes
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.4, start);
    lfo.start(start);
    lfo.stop(end + 0.02);

    // Iconic Koi... Mil Gaya main alien theme melody (3.00s):
    // Phrase 1: B4 -> C5 -> F5 -> E5
    // Phrase 2: B4 -> C5 -> E5 -> D5
    // Phrase 3: B4 -> C5 -> F5 -> E5 -> D5 -> E5
    const NOTE = {
      B4: 493.88,
      C5: 523.25,
      D5: 587.33,
      E5: 659.25,
      F5: 698.46,
    } as const;

    const sequence: Array<{ offset: number; duration: number; freq: number; accent: number }> = [
      { offset: 0.0, duration: 0.17, freq: NOTE.B4, accent: 0.95 },
      { offset: 0.17, duration: 0.17, freq: NOTE.C5, accent: 1.0 },
      { offset: 0.34, duration: 0.24, freq: NOTE.F5, accent: 1.15 },
      { offset: 0.58, duration: 0.3, freq: NOTE.E5, accent: 1.05 },

      { offset: 0.94, duration: 0.17, freq: NOTE.B4, accent: 0.95 },
      { offset: 1.11, duration: 0.17, freq: NOTE.C5, accent: 1.0 },
      { offset: 1.28, duration: 0.24, freq: NOTE.E5, accent: 1.1 },
      { offset: 1.52, duration: 0.3, freq: NOTE.D5, accent: 1.0 },

      { offset: 1.88, duration: 0.15, freq: NOTE.B4, accent: 0.95 },
      { offset: 2.03, duration: 0.15, freq: NOTE.C5, accent: 1.0 },
      { offset: 2.18, duration: 0.26, freq: NOTE.F5, accent: 1.2 },
      { offset: 2.44, duration: 0.14, freq: NOTE.E5, accent: 1.05 },
      { offset: 2.58, duration: 0.14, freq: NOTE.D5, accent: 1.0 },
      { offset: 2.72, duration: 0.28, freq: NOTE.E5, accent: 1.15 },
    ];

    sequence.forEach((note) => {
      const t0 = start + note.offset;
      const t1 = Math.min(end, t0 + note.duration);

      const carrier = ctx.createOscillator();
      const chorus = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const harmonicGain = ctx.createGain();
      const lfoDepth = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      carrier.type = 'sine';
      chorus.type = 'triangle';
      harmonic.type = 'sine';

      carrier.frequency.setValueAtTime(note.freq, t0);
      chorus.frequency.setValueAtTime(note.freq * 1.0025, t0);
      harmonic.frequency.setValueAtTime(note.freq * 2, t0);

      lfoDepth.gain.setValueAtTime(note.freq * 0.004, t0);
      lfo.connect(lfoDepth);
      lfoDepth.connect(carrier.frequency);
      lfoDepth.connect(chorus.frequency);

      // Glassy sci-fi chime attack overtone that settles into a warm synth lead
      harmonicGain.gain.setValueAtTime(isUrgent ? 0.36 : 0.28, t0);
      harmonicGain.gain.exponentialRampToValueAtTime(0.08, Math.min(t1 - 0.01, t0 + 0.09));

      filter.type = 'lowpass';
      filter.Q.setValueAtTime(2.6, t0);
      const peakCutoff = Math.min(6400, note.freq * (isUrgent ? 5.6 : 4.6) * note.accent);
      const settleCutoff = Math.min(4400, note.freq * (isUrgent ? 3.4 : 2.8));
      filter.frequency.setValueAtTime(peakCutoff, t0);
      filter.frequency.exponentialRampToValueAtTime(settleCutoff, Math.min(t1 - 0.01, t0 + 0.11));

      env.gain.setValueAtTime(0.001, t0);
      env.gain.exponentialRampToValueAtTime(0.88, t0 + 0.015);
      env.gain.setValueAtTime(0.75, Math.max(t0 + 0.02, t1 - 0.045));
      env.gain.exponentialRampToValueAtTime(0.0008, t1);

      carrier.connect(filter);
      chorus.connect(filter);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(filter);

      filter.connect(env);
      env.connect(dryBus);

      carrier.start(t0);
      chorus.start(t0);
      harmonic.start(t0);
      carrier.stop(t1 + 0.012);
      chorus.stop(t1 + 0.012);
      harmonic.stop(t1 + 0.012);
    });

    this.activeTimeout = window.setTimeout(() => {
      if (this.activeMasterGain === masterGain) {
        this.activeMasterGain = null;
      }
      try {
        masterGain.disconnect();
      } catch {
        // Ignore already-disconnected gain node
      }
      this.activeTimeout = null;
    }, totalDurationMs + 150);

    return { played: true, durationMs: totalDurationMs };
  }
}

export const alertAudio = new AlertAudioEngine();
