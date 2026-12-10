import type { AnimationEvent } from '../engine/types.ts';

type AudioContextConstructor = typeof AudioContext;

export type MusicMode = 'ambient' | 'battle';

/**
 * Procedural Web Audio API synthesizer + Gothic D-Phrygian/Harmonic-Minor
 * lookahead music engine for NECROBREACH.
 * Guards AudioContext creation and resume so headless or restricted browsers never throw.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private muted = false;
  private musicOn = true;
  private musicMode: MusicMode = 'ambient';
  private schedulerTimer: number | null = null;
  private nextNoteTime = 0;
  private stepIndex = 0;
  private gestureHooked = false;
  private noiseBuffer: AudioBuffer | null = null;

  constructor(initialMuted = false, initialMusicOn = true) {
    this.muted = initialMuted;
    this.musicOn = initialMusicOn;
    this.hookFirstUserGesture();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicOn(): boolean {
    return this.musicOn;
  }

  public isAmbienceOn(): boolean {
    return this.musicOn;
  }

  public getMusicMode(): MusicMode {
    return this.musicMode;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      try {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.03);
      } catch {
        // Ignore audio state errors
      }
    }
    if (this.muted) {
      this.stopMusicScheduler();
    } else if (this.musicOn) {
      this.startMusicScheduler();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMusicEnabled(on: boolean): void {
    this.musicOn = on;
    if (this.musicGain && this.ctx) {
      try {
        this.musicGain.gain.setTargetAtTime(
          this.musicOn && !this.muted ? (this.musicMode === 'battle' ? 0.34 : 0.28) : 0,
          this.ctx.currentTime,
          0.08,
        );
      } catch {
        // Ignore audio state errors
      }
    }
    if (this.musicOn && !this.muted) {
      this.ensureContext();
      this.startMusicScheduler();
    } else {
      this.stopMusicScheduler();
    }
  }

  public toggleMusic(): boolean {
    this.setMusicEnabled(!this.musicOn);
    return this.musicOn;
  }

  public toggleAmbience(): boolean {
    return this.toggleMusic();
  }

  public setMusicMode(mode: MusicMode): void {
    if (this.musicMode === mode) return;
    this.musicMode = mode;
    if (this.musicGain && this.ctx && this.musicOn && !this.muted) {
      try {
        this.musicGain.gain.setTargetAtTime(
          mode === 'battle' ? 0.34 : 0.28,
          this.ctx.currentTime,
          0.25,
        );
      } catch {
        // Ignore
      }
    }
  }

  private hookFirstUserGesture(): void {
    if (this.gestureHooked || typeof window === 'undefined') return;
    this.gestureHooked = true;
    const onGesture = () => {
      if (!this.muted && this.musicOn) {
        const ctx = this.ensureContext();
        if (ctx) {
          this.startMusicScheduler();
        }
      }
    };
    try {
      window.addEventListener('pointerdown', onGesture, { once: true, passive: true });
      window.addEventListener('keydown', onGesture, { once: true, passive: true });
    } catch {
      // Safe no-op in non-DOM environments
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const Ctor: AudioContextConstructor | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
      if (!Ctor) return null;

      try {
        this.ctx = new Ctor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.5;
        this.masterGain.connect(this.ctx.destination);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 1.0;
        this.sfxGain.connect(this.masterGain);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicOn ? (this.musicMode === 'battle' ? 0.34 : 0.28) : 0;
        this.musicGain.connect(this.masterGain);
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.sfxGain = null;
        this.musicGain = null;
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      try {
        void this.ctx
          .resume()
          .then(() => {
            if (this.musicOn && !this.muted) {
              this.startMusicScheduler();
            }
          })
          .catch(() => undefined);
      } catch {
        // Ignore autoplay restriction errors
      }
    } else if (this.musicOn && !this.muted && this.schedulerTimer === null) {
      this.startMusicScheduler();
    }

    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 1.8);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.045 * white) / 1.045;
      data[i] = Math.max(-1, Math.min(1, lastOut * 3.4));
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private scheduleTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    const out = this.sfxGain ?? this.masterGain;
    if (!ctx || !out) return;

    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.018, duration * 0.18));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(out);

      osc.start(now);
      osc.stop(now + duration + 0.025);
    } catch {
      // Safe no-op in restricted audio contexts
    }
  }

  private scheduleNoise(
    duration: number,
    filterFreqStart: number,
    filterFreqEnd: number,
    filterType: BiquadFilterType,
    volume: number,
    delay = 0,
    q = 1.1,
  ): void {
    const ctx = this.ensureContext();
    const out = this.sfxGain ?? this.masterGain;
    if (!ctx || !out) return;

    try {
      const now = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(filterFreqStart, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(35, filterFreqEnd), now + duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);

      src.start(now);
      src.stop(now + duration + 0.025);
    } catch {
      // Safe no-op
    }
  }

  public playHover(): void {
    this.scheduleTone(390, 460, 0.038, 'triangle', 0.032);
  }

  public playClick(): void {
    this.scheduleTone(165, 78, 0.065, 'triangle', 0.14);
    this.scheduleTone(620, 310, 0.03, 'sine', 0.05);
    this.scheduleNoise(0.04, 1200, 520, 'bandpass', 0.055);
  }

  public playMove(delay = 0): void {
    this.scheduleTone(115, 52, 0.11, 'triangle', 0.15, delay);
    this.scheduleNoise(0.09, 480, 160, 'lowpass', 0.12, delay);
  }

  public playHit(delay = 0): void {
    // Visceral flesh & bone crunch
    this.scheduleTone(150, 36, 0.2, 'sawtooth', 0.22, delay);
    this.scheduleTone(82, 32, 0.22, 'triangle', 0.18, delay);
    this.scheduleTone(720, 190, 0.075, 'square', 0.08, delay);
    this.scheduleNoise(0.14, 1650, 240, 'bandpass', 0.28, delay, 1.5);
  }

  public playPushBump(delay = 0): void {
    // Heavy stone & iron collision
    this.scheduleTone(112, 34, 0.24, 'triangle', 0.26, delay);
    this.scheduleTone(240, 88, 0.16, 'sawtooth', 0.13, delay);
    this.scheduleTone(410, 290, 0.19, 'sine', 0.07, delay);
    this.scheduleNoise(0.18, 920, 170, 'lowpass', 0.26, delay);
  }

  public playRaise(delay = 0): void {
    // Dark necromantic D-minor choral rise
    this.scheduleTone(146.83, 293.66, 0.42, 'sawtooth', 0.09, delay);
    this.scheduleTone(174.61, 349.23, 0.46, 'triangle', 0.12, delay + 0.05);
    this.scheduleTone(220.0, 440.0, 0.5, 'sine', 0.11, delay + 0.11);
    this.scheduleNoise(0.4, 240, 1400, 'bandpass', 0.1, delay, 1.8);
  }

  public playDetonate(delay = 0): void {
    // Earth-shaking sub-bass Corpse Detonation
    this.scheduleTone(95, 24, 0.48, 'sawtooth', 0.28, delay);
    this.scheduleTone(62, 22, 0.54, 'sine', 0.34, delay);
    this.scheduleTone(520, 90, 0.14, 'square', 0.09, delay + 0.02);
    this.scheduleNoise(0.44, 1800, 110, 'lowpass', 0.34, delay);
  }

  public playHarvest(delay = 0): void {
    // Eerie blood-soul siphon
    this.scheduleTone(293.66, 440, 0.2, 'sine', 0.12, delay);
    this.scheduleTone(349.23, 523.25, 0.26, 'triangle', 0.1, delay + 0.06);
  }

  public playSpell(delay = 0): void {
    this.scheduleTone(220, 440, 0.25, 'triangle', 0.13, delay);
    this.scheduleTone(330, 165, 0.28, 'sawtooth', 0.07, delay + 0.04);
    this.scheduleNoise(0.22, 1100, 340, 'bandpass', 0.09, delay);
  }

  public playAnchorHit(delay = 0): void {
    // Heavy bronze cathedral bell toll
    this.scheduleTone(146.83, 144, 0.72, 'sine', 0.22, delay);
    this.scheduleTone(293.66, 286, 0.58, 'triangle', 0.14, delay);
    this.scheduleTone(432, 412, 0.42, 'sine', 0.09, delay);
    this.scheduleTone(640, 290, 0.2, 'sawtooth', 0.07, delay);
  }

  public playBellToll(delay = 0): void {
    this.scheduleTone(130.81, 128.5, 0.9, 'sine', 0.19, delay);
    this.scheduleTone(261.63, 257, 0.75, 'triangle', 0.11, delay);
    this.scheduleTone(398, 382, 0.55, 'sine', 0.06, delay);
  }

  public playLeap(delay = 0): void {
    // Rising wind-whoosh + heavy stone landing thud
    this.scheduleTone(160, 420, 0.14, 'triangle', 0.12, delay);
    this.scheduleNoise(0.16, 480, 1400, 'bandpass', 0.14, delay, 1.4);
    this.scheduleTone(110, 46, 0.12, 'triangle', 0.18, delay + 0.13);
  }

  public playTeleport(delay = 0): void {
    // Dark shadow dissolve + phase blink chime
    this.scheduleNoise(0.18, 1800, 320, 'bandpass', 0.13, delay, 2.2);
    this.scheduleTone(587.33, 880, 0.18, 'sine', 0.11, delay + 0.04);
    this.scheduleTone(440, 220, 0.22, 'triangle', 0.08, delay + 0.08);
  }

  public playGroundSlam(delay = 0): void {
    // Heavy chain-slam crash & rattling iron impact
    this.scheduleTone(98, 28, 0.34, 'sawtooth', 0.24, delay);
    this.scheduleTone(65, 24, 0.38, 'sine', 0.28, delay);
    this.scheduleTone(520, 180, 0.14, 'square', 0.09, delay + 0.02);
    this.scheduleNoise(0.28, 1400, 180, 'lowpass', 0.28, delay);
  }

  public playSovereignCast(delay = 0): void {
    // Sovereign amethyst-bronze cathedral chord
    this.playBellToll(delay);
    this.scheduleTone(146.83, 293.66, 0.55, 'sawtooth', 0.1, delay);
    this.scheduleTone(220.0, 440.0, 0.6, 'triangle', 0.13, delay + 0.05);
    this.scheduleTone(329.63, 659.25, 0.65, 'sine', 0.11, delay + 0.1);
  }

  public playDefenseStance(delay = 0): void {
    // Iron shield lock & metallic ring
    this.scheduleTone(260, 180, 0.14, 'triangle', 0.18, delay);
    this.scheduleTone(540, 420, 0.2, 'sine', 0.11, delay + 0.02);
    this.scheduleNoise(0.08, 1500, 500, 'bandpass', 0.14, delay);
  }

  public playVictory(): void {
    const notes = [146.83, 220.0, 293.66, 369.99, 440.0];
    notes.forEach((freq, idx) => {
      this.scheduleTone(freq, freq * 1.003, 0.65, idx % 2 === 0 ? 'triangle' : 'sine', 0.14, idx * 0.1);
    });
    this.playBellToll(0.2);
  }

  public playDefeat(): void {
    const notes = [196.0, 174.61, 146.83, 110.0];
    notes.forEach((freq, idx) => {
      this.scheduleTone(freq, freq * 0.95, 0.6, 'sawtooth', 0.1, idx * 0.16);
      this.scheduleTone(freq * 0.5, freq * 0.47, 0.7, 'sine', 0.18, idx * 0.16);
    });
  }

  public playEvents(events: AnimationEvent[]): void {
    if (this.muted || events.length === 0) return;
    let offset = 0;
    const maxAudioEvents = 10;
    let played = 0;

    for (const ev of events) {
      if (played >= maxAudioEvents) break;
      switch (ev.type) {
        case 'move':
          this.playMove(offset);
          offset += 0.06;
          played++;
          break;
        case 'attack':
        case 'projectile':
          this.playSpell(offset);
          offset += 0.05;
          played++;
          break;
        case 'damage':
          this.playHit(offset);
          offset += 0.065;
          played++;
          break;
        case 'push':
        case 'bump':
          this.playPushBump(offset);
          offset += 0.07;
          played++;
          break;
        case 'chasm_fall':
          this.scheduleTone(240, 48, 0.42, 'sine', 0.2, offset);
          offset += 0.08;
          played++;
          break;
        case 'raise':
          this.playRaise(offset);
          offset += 0.1;
          played++;
          break;
        case 'detonate':
          this.playDetonate(offset);
          offset += 0.12;
          played++;
          break;
        case 'harvest':
          this.playHarvest(offset);
          offset += 0.07;
          played++;
          break;
        case 'anchor_hit':
          this.playAnchorHit(offset);
          offset += 0.1;
          played++;
          break;
        case 'heal':
          this.scheduleTone(330, 440, 0.2, 'sine', 0.1, offset);
          offset += 0.05;
          played++;
          break;
        case 'spawn':
        case 'boss_phase':
          this.playBellToll(offset);
          this.scheduleTone(92, 184, 0.36, 'sawtooth', 0.12, offset);
          offset += 0.1;
          played++;
          break;
        case 'spawn_blocked':
          this.playPushBump(offset);
          offset += 0.06;
          played++;
          break;
        case 'leap':
          this.playLeap(offset);
          offset += 0.09;
          played++;
          break;
        case 'teleport':
          this.playTeleport(offset);
          offset += 0.09;
          played++;
          break;
        case 'ground_slam':
          this.playGroundSlam(offset);
          offset += 0.11;
          played++;
          break;
        case 'sovereign_cast':
          this.playSovereignCast(offset);
          offset += 0.12;
          played++;
          break;
        case 'defense_stance':
          this.playDefenseStance(offset);
          offset += 0.07;
          played++;
          break;
        default:
          break;
      }
    }
  }

  private startMusicScheduler(): void {
    if (this.muted || !this.musicOn || typeof window === 'undefined') return;
    if (this.schedulerTimer !== null) return;
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || ctx.state !== 'running') return;

    this.nextNoteTime = ctx.currentTime + 0.05;
    this.schedulerTimer = window.setInterval(() => {
      this.pumpMusicScheduler();
    }, 80);
  }

  private stopMusicScheduler(): void {
    if (this.schedulerTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.musicGain && this.ctx) {
      try {
        this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
      } catch {
        // Ignore
      }
    }
  }

  private pumpMusicScheduler(): void {
    if (this.muted || !this.musicOn) {
      this.stopMusicScheduler();
      return;
    }
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || ctx.state !== 'running') return;

    try {
      const targetVol = this.musicMode === 'battle' ? 0.34 : 0.28;
      this.musicGain.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.12);

      // 8th-note step duration: 64 BPM in ambient, 88 BPM in battle
      const eighthSec = this.musicMode === 'battle' ? 60 / 88 / 2 : 60 / 64 / 2;
      const horizon = ctx.currentTime + 0.25;

      while (this.nextNoteTime < horizon) {
        this.scheduleMusicStep(this.stepIndex, this.nextNoteTime, eighthSec);
        this.nextNoteTime += eighthSec;
        this.stepIndex = (this.stepIndex + 1) % 64; // 8 bars of 8 eighth-notes
      }
    } catch {
      // Safe no-op
    }
  }

  private scheduleMusicStep(step: number, time: number, stepSec: number): void {
    const ctx = this.ctx;
    const out = this.musicGain;
    if (!ctx || !out) return;

    // Gothic D Phrygian / D Harmonic Minor 8-bar bass progression:
    // D2 -> D2 -> Bb1 -> A1 -> G1 -> F1 -> E1 -> A1
    const bar = Math.floor(step / 8);
    const beatInBar = step % 8;

    const barConfigs = [
      { bass: 73.42, pad: [146.83, 220.0, 261.63], arp: [293.66, 349.23, 440.0, 466.16] }, // Dm (D2)
      { bass: 73.42, pad: [146.83, 174.61, 233.08], arp: [293.66, 311.13, 349.23, 440.0] }, // Dm/Eb phrygian (D2)
      { bass: 58.27, pad: [116.54, 174.61, 233.08], arp: [233.08, 293.66, 349.23, 466.16] }, // Bb (Bb1)
      { bass: 55.0, pad: [110.0, 164.81, 277.18], arp: [220.0, 277.18, 329.63, 440.0] }, // A (A1)
      { bass: 49.0, pad: [98.0, 146.83, 233.08], arp: [196.0, 233.08, 293.66, 392.0] }, // Gm (G1)
      { bass: 43.65, pad: [87.31, 130.81, 174.61], arp: [174.61, 220.0, 261.63, 349.23] }, // F (F1)
      { bass: 41.2, pad: [82.41, 155.56, 233.08], arp: [164.81, 233.08, 293.66, 311.13] }, // Eb/E phrygian (E1)
      { bass: 55.0, pad: [110.0, 174.61, 277.18], arp: [220.0, 277.18, 349.23, 440.0] }, // A7b9 (A1)
    ];

    const cfg = barConfigs[bar] ?? barConfigs[0];

    // 1. Moody Gothic Cello / Pipe Organ Bass on beat 0 (and pulse on beat 4 in battle)
    if (beatInBar === 0 || (this.musicMode === 'battle' && beatInBar === 4)) {
      const bassDur = this.musicMode === 'battle' ? stepSec * 3.8 : stepSec * 7.6;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscA.type = 'sawtooth';
      oscA.frequency.setValueAtTime(cfg.bass, time);
      oscB.type = 'triangle';
      oscB.frequency.setValueAtTime(cfg.bass * 2, time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(this.musicMode === 'battle' ? 320 : 240, time);
      filter.Q.value = 1.4;

      const peak = this.musicMode === 'battle' ? 0.22 : 0.18;
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(peak, time + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + bassDur);

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(out);

      oscA.start(time);
      oscB.start(time);
      oscA.stop(time + bassDur + 0.04);
      oscB.stop(time + bassDur + 0.04);
    }

    // 2. Soft Choir Pad Swells at the start of every 2-bar phrase
    if (beatInBar === 0 && bar % 2 === 0) {
      const padDur = stepSec * 14.5;
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'bandpass';
      padFilter.frequency.setValueAtTime(420, time);
      padFilter.Q.value = 0.9;

      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.0001, time);
      padGain.gain.linearRampToValueAtTime(0.11, time + padDur * 0.35);
      padGain.gain.exponentialRampToValueAtTime(0.0001, time + padDur);

      padFilter.connect(padGain);
      padGain.connect(out);

      for (const voiceFreq of cfg.pad) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(voiceFreq, time);
        osc.connect(padFilter);
        osc.start(time);
        osc.stop(time + padDur + 0.05);
      }
    }

    // 3. Dark Harpsichord / Bell Arpeggio
    const arpPattern = [0, 1, 2, 3, 2, 1, 3, 2];
    const shouldPlayArp =
      this.musicMode === 'battle' || beatInBar === 0 || beatInBar === 2 || beatInBar === 4 || beatInBar === 6;
    if (shouldPlayArp) {
      const noteIdx = arpPattern[beatInBar] ?? 0;
      const freq = cfg.arp[noteIdx] ?? cfg.arp[0];
      const arpDur = stepSec * (this.musicMode === 'battle' ? 1.3 : 2.1);

      const osc = ctx.createOscillator();
      const bell = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      bell.type = 'sine';
      bell.frequency.setValueAtTime(freq * 2, time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1450, time);
      filter.frequency.exponentialRampToValueAtTime(420, time + arpDur);

      const vol = beatInBar === 0 ? 0.095 : 0.065;
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(vol, time + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + arpDur);

      osc.connect(filter);
      bell.connect(filter);
      filter.connect(gain);
      gain.connect(out);

      osc.start(time);
      bell.start(time);
      osc.stop(time + arpDur + 0.03);
      bell.stop(time + arpDur + 0.03);
    }

    // 4. Subtle Low War-Drum Pulse during battle mode
    if (this.musicMode === 'battle' && (beatInBar === 0 || beatInBar === 4 || beatInBar === 6)) {
      const accent = beatInBar === 0 ? 1.0 : beatInBar === 4 ? 0.8 : 0.55;
      const drumOsc = ctx.createOscillator();
      const drumGain = ctx.createGain();

      drumOsc.type = 'sine';
      drumOsc.frequency.setValueAtTime(86 * accent, time);
      drumOsc.frequency.exponentialRampToValueAtTime(34, time + 0.22);

      drumGain.gain.setValueAtTime(0.0001, time);
      drumGain.gain.linearRampToValueAtTime(0.18 * accent, time + 0.008);
      drumGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);

      drumOsc.connect(drumGain);
      drumGain.connect(out);
      drumOsc.start(time);
      drumOsc.stop(time + 0.26);

      // Muted skin thud
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.getNoiseBuffer(ctx);
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'lowpass';
      nFilter.frequency.setValueAtTime(280, time);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, time);
      nGain.gain.linearRampToValueAtTime(0.06 * accent, time + 0.006);
      nGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);
      noiseSrc.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(out);
      noiseSrc.start(time);
      noiseSrc.stop(time + 0.12);
    }
  }
}
