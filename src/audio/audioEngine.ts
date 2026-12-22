import type { TrackConfig } from '../types/config';

export interface AudioMetrics {
  low: number;
  mid: number;
  high: number;
  energy: number;
  bars: number[];
}

// 20ms 8kHz 16-bit mono pure digital silence WAV for iOS Safari / WeChat WebView audio pre-unlock
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRmQBAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

interface Deck {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  trackIndex: number;
  opId: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));

  private decks: [Deck, Deck];
  private activeDeckIndex: 0 | 1 = 0;
  private currentTrackIndex = 0;
  private isPlayingState = false;
  private isMuted = false;
  private crossfadeDuration = 1.0;
  private preloadedIndices = new Set<number>();

  private readonly metrics: AudioMetrics = {
    low: 0,
    mid: 0,
    high: 0,
    energy: 0,
    bars: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
  };

  private onTrackEndedCb: ((nextIndex: number) => void) | null = null;

  constructor(
    private readonly basePath: string,
    private readonly tracks: TrackConfig[]
  ) {
    this.decks = [this.createDeck(0), this.createDeck(1)];
    if (tracks.length > 0) {
      // Preload ONLY Track 1 initially (mobile & WeChat bandwidth-friendly)
      this.prepareDeck(this.decks[0], 0, 'auto');
      this.preloadedIndices.add(0);
    }
  }

  private createDeck(deckId: 0 | 1): Deck {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'none';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    const deck: Deck = { audio, source: null, gain: null, trackIndex: -1, opId: 0 };
    audio.addEventListener('ended', () => {
      if (this.activeDeckIndex !== deckId || !this.isPlayingState || deck.trackIndex < 0) return;
      if (this.tracks.length <= 1) {
        this.safeResetTime(audio);
        audio.play().catch(() => {});
        return;
      }
      const nextIdx = (this.currentTrackIndex + 1) % this.tracks.length;
      this.onTrackEndedCb?.(nextIdx);
    });
    return deck;
  }

  private safeResetTime(audio: HTMLAudioElement): void {
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore InvalidStateError on legacy WebKit when readyState === 0
    }
  }

  private resolveSrc(track: TrackConfig): string {
    return `${this.basePath}/${track.src}`.replace(/\/+/g, '/');
  }

  private prepareDeck(deck: Deck, trackIndex: number, preload: 'auto' | 'metadata' | 'none' = 'auto'): void {
    const track = this.tracks[trackIndex];
    if (!track) return;
    const url = this.resolveSrc(track);
    if (deck.trackIndex !== trackIndex || !deck.audio.src.endsWith(url)) {
      deck.audio.preload = preload;
      deck.audio.src = url;
      deck.audio.load();
      deck.trackIndex = trackIndex;
    }
  }

  private ensureContext(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      for (const deck of this.decks) {
        deck.source = this.ctx.createMediaElementSource(deck.audio);
        deck.gain = this.ctx.createGain();
        deck.gain.gain.value = 0;
        deck.source.connect(deck.gain);
        deck.gain.connect(this.masterGain);
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  public onAutoAdvance(cb: (nextIndex: number) => void): void {
    this.onTrackEndedCb = cb;
  }

  /**
   * Unlocks Web Audio & synchronously pre-activates both HTMLAudioElement decks at gain=0
   * inside the user-tap gesture stack so delayed 1.10s BGM launch and auto-advance track
   * crossfade stay 100% audible in iOS Safari and WeChat WKWebView.
   */
  public unlockOnly(): void {
    this.ensureContext();
    const now = this.ctx ? this.ctx.currentTime : 0;
    this.preActivateDeck(this.decks[0], true, now);
    this.preActivateDeck(this.decks[1], false, now);
  }

  private preActivateDeck(deck: Deck, preferTrack1: boolean, now: number): void {
    if (deck.gain && this.ctx) {
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setValueAtTime(0, now);
    }

    const hasPreparedTrack1 = preferTrack1 && deck.trackIndex === 0 && Boolean(deck.audio.src);
    if (!hasPreparedTrack1) {
      if (deck.audio.src !== SILENT_WAV_DATA_URI) {
        deck.audio.src = SILENT_WAV_DATA_URI;
        deck.trackIndex = -1;
      }
    }

    const token = ++deck.opId;
    const playPromise = deck.audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (deck.opId === token && !this.isPlayingState) {
            deck.audio.pause();
            this.safeResetTime(deck.audio);
          }
        })
        .catch(() => {
          // Ignore aborted pre-activation promises
        });
    }
  }

  public pauseAll(): void {
    for (const d of this.decks) {
      d.opId += 1;
      d.audio.pause();
      if (d.gain && this.ctx) {
        d.gain.gain.cancelScheduledValues(this.ctx.currentTime);
        d.gain.gain.setValueAtTime(0, this.ctx.currentTime);
      }
    }
    this.isPlayingState = false;
  }

  /**
   * Synthesizes a pure, crystalline glass-droplet windchime with short airy stereo delay
   * for the pre-BGM two-bounce intro (step 1: clear C6 crystal; step 2: pitch-elevated E6 crystal).
   */
  public playCrystalDropChime(step: 1 | 2): void {
    if (this.isMuted) return;
    if (!this.ensureContext() || !this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const baseFreq = step === 1 ? 1046.5 : 1318.51; // C6 -> E6 clean luminous lift
    const glideFrom = baseFreq * 0.89;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3800, now);
    filter.Q.value = 0.65;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.14, now + 0.009);
    env.gain.exponentialRampToValueAtTime(0.025, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    // Primary water-crystal droplet sine with micro upward pitch glide
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(glideFrom, now);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.018);

    // Silvery crystalline 2nd & 3rd harmonic bell overtones (delicate & non-harsh)
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(baseFreq * 2.002, now);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.26, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    const osc3 = this.ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(baseFreq * 3.005, now);
    const g3 = this.ctx.createGain();
    g3.gain.setValueAtTime(0.09, now);
    g3.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    // Subtle clean short reverb reflections (75ms & 165ms)
    const d1 = this.ctx.createDelay(0.5);
    d1.delayTime.value = 0.078;
    const dg1 = this.ctx.createGain();
    dg1.gain.value = 0.26;

    const d2 = this.ctx.createDelay(0.5);
    d2.delayTime.value = 0.168;
    const dg2 = this.ctx.createGain();
    dg2.gain.value = 0.13;

    osc1.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    osc3.connect(g3);
    g3.connect(filter);

    filter.connect(env);
    env.connect(this.masterGain);

    env.connect(d1);
    d1.connect(dg1);
    dg1.connect(this.masterGain);

    env.connect(d2);
    d2.connect(dg2);
    dg2.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + 1.2);
    osc2.stop(now + 0.62);
    osc3.stop(now + 0.32);
  }

  /**
   * Unlocks Web Audio on user interaction and starts Track 1 immediately at 0.000s
   * for millisecond-locked intro choreography.
   */
  public async startFromBeginning(trackIndex = 0): Promise<boolean> {
    this.ensureContext();
    this.currentTrackIndex = trackIndex;

    const active = this.decks[this.activeDeckIndex];
    const inactive = this.decks[this.activeDeckIndex === 0 ? 1 : 0];
    active.opId += 1;
    inactive.opId += 1;

    inactive.audio.pause();
    if (inactive.gain && this.ctx) {
      inactive.gain.gain.cancelScheduledValues(this.ctx.currentTime);
      inactive.gain.gain.setValueAtTime(0, this.ctx.currentTime);
    }

    this.prepareDeck(active, trackIndex, 'auto');
    this.safeResetTime(active.audio);

    if (active.gain && this.ctx) {
      const now = this.ctx.currentTime;
      active.gain.gain.cancelScheduledValues(now);
      active.gain.gain.setValueAtTime(0.001, now);
      active.gain.gain.linearRampToValueAtTime(1.0, now + 0.06);
    }

    this.isPlayingState = true;
    try {
      await active.audio.play();
      // Gently lazy-preload Track 2 in background 5s after start
      this.scheduleLazyPreload((trackIndex + 1) % this.tracks.length, 5000);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Switches to target track with silky 1.0s crossfade between dual decks.
   */
  public async switchTrack(targetIndex: number, crossfadeSec = this.crossfadeDuration): Promise<void> {
    if (targetIndex < 0 || targetIndex >= this.tracks.length) return;
    this.ensureContext();

    const outgoing = this.decks[this.activeDeckIndex];
    const nextDeckIdx: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    const incoming = this.decks[nextDeckIdx];
    outgoing.opId += 1;
    incoming.opId += 1;

    this.activeDeckIndex = nextDeckIdx;
    this.currentTrackIndex = targetIndex;

    this.prepareDeck(incoming, targetIndex, 'auto');
    this.preloadedIndices.add(targetIndex);
    this.safeResetTime(incoming.audio);

    const fade = Math.max(0.15, crossfadeSec);
    if (this.ctx && incoming.gain && outgoing.gain) {
      const now = this.ctx.currentTime;
      // Smooth equal-power style ramp
      incoming.gain.gain.cancelScheduledValues(now);
      incoming.gain.gain.setValueAtTime(0.0001, now);
      incoming.gain.gain.linearRampToValueAtTime(1.0, now + fade);

      outgoing.gain.gain.cancelScheduledValues(now);
      const curOut = Math.max(0.0001, outgoing.gain.gain.value);
      outgoing.gain.gain.setValueAtTime(curOut, now);
      outgoing.gain.gain.linearRampToValueAtTime(0.0001, now + fade);

      window.setTimeout(() => {
        if (this.activeDeckIndex !== (nextDeckIdx === 0 ? 1 : 0)) {
          outgoing.audio.pause();
        }
      }, Math.ceil(fade * 1000) + 120);
    } else {
      outgoing.audio.pause();
    }

    this.isPlayingState = true;
    try {
      await incoming.audio.play();
    } catch {
      // Ignore autoplay restriction in non-gesture environments
    }

    // Lazily warm up the next track after switch
    this.scheduleLazyPreload((targetIndex + 1) % this.tracks.length, 6000);
  }

  private scheduleLazyPreload(trackIndex: number, delayMs: number): void {
    if (this.preloadedIndices.has(trackIndex) || !this.tracks[trackIndex]) return;
    this.preloadedIndices.add(trackIndex);
    window.setTimeout(() => {
      const standbyDeck = this.decks[this.activeDeckIndex === 0 ? 1 : 0];
      if (standbyDeck.audio.paused) {
        this.prepareDeck(standbyDeck, trackIndex, 'metadata');
      }
    }, delayMs);
  }

  public togglePlayPause(): boolean {
    this.ensureContext();
    const active = this.decks[this.activeDeckIndex];
    active.opId += 1;
    if (this.isPlayingState && !active.audio.paused) {
      active.audio.pause();
      this.isPlayingState = false;
    } else {
      this.isPlayingState = true;
      active.audio.play().catch(() => {});
    }
    return this.isPlayingState;
  }

  public isPlaying(): boolean {
    return this.isPlayingState;
  }

  public getCurrentTrackIndex(): number {
    return this.currentTrackIndex;
  }

  public getCurrentTimeMs(): number | null {
    const active = this.decks[this.activeDeckIndex];
    if (!active || active.audio.paused || Number.isNaN(active.audio.currentTime)) {
      return null;
    }
    return active.audio.currentTime * 1000;
  }

  public getProgress(): { current: number; duration: number } {
    const active = this.decks[this.activeDeckIndex];
    const track = this.tracks[this.currentTrackIndex];
    const current = active ? active.audio.currentTime || 0 : 0;
    const duration =
      active && Number.isFinite(active.audio.duration) && active.audio.duration > 0
        ? active.audio.duration
        : track?.duration || 1;
    return { current, duration };
  }

  /**
   * Restrained crystalline windchime micro-SFX for ornament taps.
   * Carefully low-passed and kept softly below BGM (-18dB relative) so it never clashes.
   */
  public playWindChime(seedIndex = 0): void {
    if (this.isMuted) return;
    if (!this.ensureContext() || !this.ctx || !this.masterGain) return;

    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const baseFreq = pentatonic[Math.abs(seedIndex) % pentatonic.length];
    const now = this.ctx.currentTime;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2100, now);
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.058, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 2.003, now);
    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.16, now);

    osc1.connect(filter);
    osc2.connect(overtoneGain);
    overtoneGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.1);
    osc2.stop(now + 1.1);
  }

  /**
   * Returns the cached equalizer bars computed by the current frame's sampleMetrics() pass
   * (zero redundant FFT reads or double-stepped smoothing).
   */
  public getCachedBars(): number[] {
    return this.metrics.bars;
  }

  public sampleMetrics(elapsed: number): AudioMetrics {
    const active = this.decks[this.activeDeckIndex];
    const hasLiveAudio = this.analyser && active && !active.audio.paused && this.isPlayingState;

    if (hasLiveAudio && this.analyser) {
      this.analyser.getByteFrequencyData(this.freqData);
      const len = this.freqData.length;

      let lowSum = 0;
      const lowEnd = Math.min(8, len);
      for (let i = 1; i < lowEnd; i++) lowSum += this.freqData[i];
      const rawLow = lowSum / Math.max(1, (lowEnd - 1) * 255);

      let midSum = 0;
      const midEnd = Math.min(34, len);
      for (let i = lowEnd; i < midEnd; i++) midSum += this.freqData[i];
      const rawMid = midSum / Math.max(1, (midEnd - lowEnd) * 255);

      let highSum = 0;
      const highEnd = Math.min(72, len);
      for (let i = midEnd; i < highEnd; i++) highSum += this.freqData[i];
      const rawHigh = highSum / Math.max(1, (highEnd - midEnd) * 255);

      // Gentle responsive envelope smoothing
      this.metrics.low += (Math.pow(rawLow, 1.25) - this.metrics.low) * 0.34;
      this.metrics.mid += (rawMid - this.metrics.mid) * 0.28;
      this.metrics.high += (rawHigh - this.metrics.high) * 0.28;
      this.metrics.energy = this.metrics.low * 0.55 + this.metrics.mid * 0.3 + this.metrics.high * 0.15;

      for (let b = 0; b < 8; b++) {
        const bin = 2 + b * 6;
        const val = (this.freqData[Math.min(bin, len - 1)] || 0) / 255;
        this.metrics.bars[b] += (Math.max(0.08, val) - this.metrics.bars[b]) * 0.35;
      }
    } else {
      // Soft ambient breathing fallback when paused or before audio playback
      const pulse = 0.08 + 0.05 * Math.sin(elapsed * 2.1);
      this.metrics.low += (pulse - this.metrics.low) * 0.1;
      this.metrics.mid += (pulse * 0.8 - this.metrics.mid) * 0.1;
      this.metrics.high += (pulse * 0.6 - this.metrics.high) * 0.1;
      this.metrics.energy = this.metrics.low;
      for (let b = 0; b < 8; b++) {
        const target = this.isPlayingState ? 0.18 + 0.14 * Math.abs(Math.sin(elapsed * 3.1 + b * 0.7)) : 0.08;
        this.metrics.bars[b] += (target - this.metrics.bars[b]) * 0.15;
      }
    }

    return this.metrics;
  }

  public dispose(): void {
    for (const d of this.decks) {
      d.audio.pause();
      d.audio.src = '';
    }
    this.ctx?.close().catch(() => {});
  }
}
