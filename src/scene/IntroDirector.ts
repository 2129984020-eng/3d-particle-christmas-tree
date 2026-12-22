import * as THREE from 'three';
import gsap from 'gsap';
import type { IntroConfig, TreeShapeType } from '../types/config';
import { evaluateSpiralPoint, TREE_APEX_Y } from './RibbonStrand';

export type IntroPhase =
  | 'standby'
  | 'bounce_1'
  | 'bounce_2'
  | 'spiral_ascent'
  | 'inhale'
  | 'supernova'
  | 'done';

export interface IntroFrameState {
  phase: IntroPhase;
  // Snowflake transform & elastic jelly spring deformation
  snowflakePos: THREE.Vector3;
  snowflakeRot: THREE.Euler;
  snowflakeScaleY: number;
  snowflakeUniformScale: number;
  // Tree, ribbon & supernova progression
  ribbonDrawProgress: number;
  treeActive: number;
  waterfallY: number;
  waterfallActive: number;
  postDropSec: number; // > 0 after exact beatDropMs
  // Camera & cinema post-processing
  cameraOverride: boolean;
  cameraPos: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  fovOffset: number;
  chromaAmount: number;
  radialBlur: number;
  vignette: number;
  bloomBoost: number;
  auroraDepthSoftness: number;
  // One-shot choreography triggers
  justHitBounce1: boolean;
  justHitBounce2: boolean;
  justStartMusic: boolean;
  justBeatDropped: boolean;
  justWaterfallHitIce: boolean;
  justStartCalligraphy: boolean;
  justCompleted: boolean;
  bounce1Spot: { x: number; z: number };
  bounce2Spot: { x: number; z: number };
}

function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutSine(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return -(Math.cos(Math.PI * c) - 1) * 0.5;
}

/**
 * Evaluates micro-elastic jelly spring scaleY during contact & rebound phase (p in [0, 1]):
 *   0.00 -> 0.30 : instant impact compression 1.0 -> 0.65
 *   0.30 -> 0.78 : snappy elastic spring rebound 0.65 -> 1.20
 *   0.78 -> 1.00 : high-damping settle 1.20 -> 1.12 launching off the ice
 */
function evalJellyContactScaleY(p: number): number {
  const c = Math.min(1, Math.max(0, p));
  if (c < 0.30) {
    const k = easeOutCubic(c / 0.30);
    return THREE.MathUtils.lerp(1.0, 0.65, k);
  }
  if (c < 0.78) {
    const k = easeInOutSine((c - 0.30) / 0.48);
    return THREE.MathUtils.lerp(0.65, 1.20, k);
  }
  const k = (c - 0.78) / 0.22;
  return THREE.MathUtils.lerp(1.20, 1.12, k);
}

interface DropRigState {
  pullP: number;
  fovKick: number;
  radialBlur: number;
  chroma: number;
  bloomBoost: number;
  vignette: number;
  starScale: number;
  auroraSoft: number;
}

/**
 * V3 Cinema Intro Choreographer (GSAP-Driven Curves & Whip Pull-Back):
 *   - 0.00s -> 0.55s : Pre-BGM Bounce #1 (left-front ice impact + jelly squash 0.65->1.20 + crystal chime 1)
 *   - 0.55s -> 1.10s : Pre-BGM Bounce #2 (tree-base front edge + jelly squash 0.65->1.20 + crystal chime 2)
 *   - 1.10s          : Zero-latency Track 1 launch; timeline switches strictly to audio.currentTime
 *   - tAudio 0 -> beatMs - 220ms : 5.5-turn spiral ascent with second-half micro-acceleration (zero apex stall!)
 *   - tAudio beatMs - 220ms -> beatMs : Crisp 0.22s gravitational inhale contraction + tight vignette
 *   - tAudio >= beatMs : GSAP-driven high-damping Whip Pull-Back + 0.18s radial blur/impulse + optical peak + 3-layer supernova
 *   - tAudio >= beatMs + 550ms : Ice lake reflection ripple + 2.2s cursive stardust pen-nib calligraphy
 */
export class IntroDirector {
  private active = false;
  private startPerfMs = 0;
  private musicStartPerfMs = 0;
  private userTookControl = false;

  // Deterministic QA freeze override (null during normal live playback)
  private demoFreeze: { preMs?: number; audioMs?: number } | null = null;

  private bounce1Fired = false;
  private bounce2Fired = false;
  private musicFired = false;
  private beatDropFired = false;
  private waterfallIceFired = false;
  private calligraphyFired = false;
  private completedFired = false;

  private readonly snowPos = new THREE.Vector3(0, 3.85, 0);
  private readonly snowRot = new THREE.Euler(0, 0, 0);
  private readonly camPos = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3();
  private readonly spiralStart = new THREE.Vector3();

  private readonly bounce1Spot = { x: -1.62, z: 2.02 };
  private readonly bounce2Spot: { x: number; z: number };

  // GSAP Easing curves & audio-clock-scrubbed Whip Pull-Back timeline
  private readonly easeSpiralAccel = gsap.parseEase('power1.in');
  private readonly easeInhaleSnap = gsap.parseEase('power3.in');
  private readonly dropRig: DropRigState = {
    pullP: 0,
    fovKick: 0,
    radialBlur: 0,
    chroma: 0,
    bloomBoost: 0,
    vignette: 0.62,
    starScale: 0.66,
    auroraSoft: 0.5,
  };
  private readonly dropTimeline: gsap.core.Timeline;

  constructor(
    private readonly cfg: IntroConfig,
    private readonly shape: TreeShapeType,
    private readonly isPortrait: boolean
  ) {
    evaluateSpiralPoint(0, this.shape, this.spiralStart);
    this.bounce2Spot = { x: this.spiralStart.x, z: this.spiralStart.z };

    // Paused GSAP timeline scrubbed deterministically by exact audio-synced tPostSec
    this.dropTimeline = gsap.timeline({ paused: true });
    this.dropTimeline
      // High-damping exponential Whip Pull-Back from apex close-up to full panoramic framing
      .fromTo(
        this.dropRig,
        { pullP: 0 },
        { pullP: 1, duration: 1.08, ease: 'expo.out' },
        0
      )
      // Dramatic FOV kick-out on impact followed by silky optical settle
      .fromTo(
        this.dropRig,
        { fovKick: -6.2 },
        { fovKick: 8.6, duration: 0.065, ease: 'power3.out' },
        0
      )
      .to(
        this.dropRig,
        { fovKick: 0, duration: 0.44, ease: 'power3.out' },
        0.065
      )
      // Crisp 0.18s radial zoom blur synced to Whip Pull-Back peak
      .fromTo(
        this.dropRig,
        { radialBlur: 0.86 },
        { radialBlur: 0, duration: 0.18, ease: 'power2.out' },
        0
      )
      // Outer-edge chromatic micro-dispersion decaying cleanly within 0.42s
      .fromTo(
        this.dropRig,
        { chroma: 0.0088 },
        { chroma: 0, duration: 0.42, ease: 'power2.out' },
        0
      )
      // HDR bloom surge illuminating accretion burst + waterfall crest without white-out
      .fromTo(
        this.dropRig,
        { bloomBoost: 0.56 },
        { bloomBoost: 0, duration: 0.48, ease: 'power3.out' },
        0
      )
      // Vignette snaps open from breathless gravitational inhale to panoramic openness
      .fromTo(
        this.dropRig,
        { vignette: 0.62 },
        { vignette: 0.25, duration: 0.46, ease: 'power3.out' },
        0
      )
      // Apex hexagonal star pops crisp and settles onto the crown
      .fromTo(
        this.dropRig,
        { starScale: 0.66 },
        { starScale: 1.14, duration: 0.09, ease: 'back.out(2.2)' },
        0
      )
      .to(
        this.dropRig,
        { starScale: 0.96, duration: 0.28, ease: 'power2.out' },
        0.09
      )
      .fromTo(
        this.dropRig,
        { auroraSoft: 0.52 },
        { auroraSoft: 0, duration: 0.44, ease: 'power2.out' },
        0
      );
  }

  public start(): void {
    this.active = true;
    this.demoFreeze = null;
    this.startPerfMs = performance.now();
    this.musicStartPerfMs = 0;
    this.userTookControl = false;

    this.bounce1Fired = false;
    this.bounce2Fired = false;
    this.musicFired = false;
    this.beatDropFired = false;
    this.waterfallIceFired = false;
    this.calligraphyFired = false;
    this.completedFired = false;
    this.dropTimeline.time(0);
  }

  public yieldCameraToUser(): void {
    this.userTookControl = true;
  }

  public isRunning(): boolean {
    return this.active;
  }

  public getStandbyState(elapsed: number): IntroFrameState {
    const standbyDist = this.isPortrait ? 13.8 : 10.6;
    const standbyY = this.isPortrait ? 3.8 : 3.55;
    this.snowPos.set(0, 3.92 + Math.sin(elapsed * 1.55) * 0.11, 0);
    this.snowRot.set(
      Math.sin(elapsed * 0.85) * 0.16,
      Math.sin(elapsed * 0.62) * 0.34,
      elapsed * 0.32
    );
    this.camPos.set(Math.sin(elapsed * 0.08) * 1.2, standbyY, standbyDist);
    this.camTarget.set(0, 3.25, 0);

    return {
      phase: 'standby',
      snowflakePos: this.snowPos,
      snowflakeRot: this.snowRot,
      snowflakeScaleY: 1.0,
      snowflakeUniformScale: this.isPortrait ? 1.48 : 1.38,
      ribbonDrawProgress: 0,
      treeActive: 0,
      waterfallY: 8.2,
      waterfallActive: 0,
      postDropSec: -1,
      cameraOverride: false,
      cameraPos: this.camPos,
      cameraTarget: this.camTarget,
      fovOffset: 0,
      chromaAmount: 0,
      radialBlur: 0,
      vignette: 0.24,
      bloomBoost: 0,
      auroraDepthSoftness: 0,
      justHitBounce1: false,
      justHitBounce2: false,
      justStartMusic: false,
      justBeatDropped: false,
      justWaterfallHitIce: false,
      justStartCalligraphy: false,
      justCompleted: false,
      bounce1Spot: this.bounce1Spot,
      bounce2Spot: this.bounce2Spot,
    };
  }

  public forceComplete(elapsed: number): IntroFrameState {
    this.active = false;
    this.demoFreeze = null;
    this.bounce1Fired = true;
    this.bounce2Fired = true;
    this.musicFired = true;
    this.beatDropFired = true;
    this.waterfallIceFired = true;
    this.calligraphyFired = true;
    this.completedFired = true;
    return this.makeDoneState(elapsed);
  }

  public freezeForAudit(params: { preMs?: number; audioMs?: number }): void {
    this.active = true;
    this.userTookControl = false;
    this.demoFreeze = params;
    this.bounce1Fired = false;
    this.bounce2Fired = false;
    this.musicFired = params.audioMs !== undefined;
    this.beatDropFired = false;
    this.waterfallIceFired = false;
    this.calligraphyFired = false;
    this.completedFired = false;
  }

  private makeDoneState(elapsed: number): IntroFrameState {
    this.snowPos.set(0, TREE_APEX_Y, 0);
    this.snowRot.set(0, elapsed * 0.42, 0);
    return {
      phase: 'done',
      snowflakePos: this.snowPos,
      snowflakeRot: this.snowRot,
      snowflakeScaleY: 1.0,
      snowflakeUniformScale: 0.96,
      ribbonDrawProgress: 1.0,
      treeActive: 1.0,
      waterfallY: -1.0,
      waterfallActive: 0,
      postDropSec: -1,
      cameraOverride: false,
      cameraPos: this.camPos,
      cameraTarget: this.camTarget,
      fovOffset: 0,
      chromaAmount: 0,
      radialBlur: 0,
      vignette: 0.25,
      bloomBoost: 0,
      auroraDepthSoftness: 0,
      justHitBounce1: false,
      justHitBounce2: false,
      justStartMusic: false,
      justBeatDropped: false,
      justWaterfallHitIce: false,
      justStartCalligraphy: false,
      justCompleted: false,
      bounce1Spot: this.bounce1Spot,
      bounce2Spot: this.bounce2Spot,
    };
  }

  public update(elapsed: number, audioTimeMs: number | null): IntroFrameState {
    if (!this.active) {
      return this.makeDoneState(elapsed);
    }

    const heroZ = this.isPortrait ? 17.4 : 14.8;
    const heroY = this.isPortrait ? 4.05 : 3.72;
    const heroTargetY = this.isPortrait ? 3.55 : 3.44;

    const preMs =
      this.demoFreeze?.preMs !== undefined
        ? this.demoFreeze.preMs
        : this.demoFreeze?.audioMs !== undefined
          ? 1100 + this.demoFreeze.audioMs
          : performance.now() - this.startPerfMs;

    // ==================== PHASE A: PRE-BGM JELLY TWO-BOUNCE (0.00s -> 1.10s) ====================
    if (preMs < 1100 && !this.musicFired) {
      let justHitBounce1 = false;
      let justHitBounce2 = false;

      if (preMs < 550) {
        if (preMs < 360) {
          const p = preMs / 360;
          const x = THREE.MathUtils.lerp(0, this.bounce1Spot.x, easeInOutSine(p));
          const z = THREE.MathUtils.lerp(0, this.bounce1Spot.z, easeInOutSine(p));
          const y = THREE.MathUtils.lerp(3.92, 0.26, p * p) + Math.sin(p * Math.PI) * 0.45;
          this.snowPos.set(x, y, z);
          this.snowRot.set(p * 0.35, elapsed * 0.9 + p * 1.8, -p * 0.45);

          this.camPos.set(
            THREE.MathUtils.lerp(0, -0.8, p),
            THREE.MathUtils.lerp(this.isPortrait ? 3.8 : 3.55, 2.65, p),
            THREE.MathUtils.lerp(this.isPortrait ? 13.8 : 10.6, this.isPortrait ? 11.4 : 8.8, p)
          );
          this.camTarget.set(x * 0.55, THREE.MathUtils.lerp(3.2, 1.25, p), z * 0.45);

          return this.packPreBounce('bounce_1', 1.0, 1.22, false, false);
        }

        if (!this.bounce1Fired) {
          this.bounce1Fired = true;
          justHitBounce1 = true;
        }
        const cp = (preMs - 360) / 190;
        const scaleY = evalJellyContactScaleY(cp);
        const yOffset = scaleY < 1.0 ? -(1.0 - scaleY) * 0.26 : (scaleY - 1.0) * 0.38;
        this.snowPos.set(this.bounce1Spot.x, 0.26 + yOffset, this.bounce1Spot.z);
        this.snowRot.set(0.18 * (1 - cp), elapsed * 1.1, -0.25 * (1 - cp));

        this.camPos.set(-0.85, 2.55, this.isPortrait ? 11.2 : 8.6);
        this.camTarget.set(this.bounce1Spot.x * 0.6, 1.05, this.bounce1Spot.z * 0.55);

        return this.packPreBounce('bounce_1', scaleY, 1.22, justHitBounce1, false);
      }

      if (preMs < 920) {
        const p = (preMs - 550) / 370;
        const x = THREE.MathUtils.lerp(this.bounce1Spot.x, this.bounce2Spot.x, p);
        const z = THREE.MathUtils.lerp(this.bounce1Spot.z, this.bounce2Spot.z, p);
        const y = 0.26 + Math.sin(p * Math.PI) * 2.15;
        const scaleY = 1.0 + 0.12 * Math.exp(-p * 6.5) * Math.cos(p * 10.0);

        this.snowPos.set(x, y, z);
        this.snowRot.set(Math.sin(p * Math.PI) * 0.3, elapsed * 1.3 + p * 2.4, (0.5 - p) * 0.55);

        this.camPos.set(
          THREE.MathUtils.lerp(-0.85, 0.95, easeInOutSine(p)),
          THREE.MathUtils.lerp(2.55, 2.35, p),
          THREE.MathUtils.lerp(this.isPortrait ? 11.2 : 8.6, this.isPortrait ? 10.2 : 7.8, p)
        );
        this.camTarget.set(x * 0.72, 0.95 + Math.sin(p * Math.PI) * 0.65, z * 0.65);

        return this.packPreBounce('bounce_2', scaleY, 1.18, false, false);
      }

      if (!this.bounce2Fired) {
        this.bounce2Fired = true;
        justHitBounce2 = true;
      }
      const cp = (preMs - 920) / 180;
      const scaleY = evalJellyContactScaleY(cp);
      const yOffset = scaleY < 1.0 ? -(1.0 - scaleY) * 0.24 : (scaleY - 1.0) * 0.44;
      this.snowPos.set(this.bounce2Spot.x, 0.26 + yOffset, this.bounce2Spot.z);
      this.snowRot.set(0.18, 0.22, elapsed * 0.45);

      this.camPos.set(1.05, 2.15, this.isPortrait ? 9.8 : 7.4);
      this.camTarget.set(this.bounce2Spot.x * 0.8, 0.78, this.bounce2Spot.z * 0.75);

      return this.packPreBounce('bounce_2', scaleY, 1.18, false, justHitBounce2);
    }

    // ==================== PHASE B: MUSIC LAUNCH & AUDIO-SYNCED CHOREOGRAPHY ====================
    let justStartMusic = false;
    if (!this.musicFired) {
      this.musicFired = true;
      this.musicStartPerfMs = performance.now();
      justStartMusic = true;
    }

    const fallbackAudioMs = Math.max(0, performance.now() - this.musicStartPerfMs);
    const tAudioMs =
      this.demoFreeze?.audioMs !== undefined
        ? this.demoFreeze.audioMs
        : audioTimeMs !== null && audioTimeMs > 18
          ? audioTimeMs
          : fallbackAudioMs;

    const beatMs = this.cfg.beatDropMs; // 3655ms (measured from Track 1)
    // Crisp 0.22s gravitational inhale right before exact beat drop (3435ms -> 3655ms)
    const inhaleDurationMs = 220;
    const inhaleStartMs = Math.max(1200, beatMs - inhaleDurationMs);

    // 1. Spiral Ascent: 5.5 turns with micro-accelerating second half converging cleanly into apex (ZERO pre-apex stall!)
    if (tAudioMs < inhaleStartMs) {
      const p = Math.min(1, tAudioMs / inhaleStartMs);
      // Blended GSAP power1.in curve: buoyant liftoff, accelerating smoothly as spiral tightens into the crown!
      const u = THREE.MathUtils.lerp(p, this.easeSpiralAccel(p), 0.52);
      evaluateSpiralPoint(u, this.shape, this.snowPos);

      const scaleY = 1.0 + 0.14 * Math.exp(-tAudioMs / 95) * Math.cos(tAudioMs * 0.032);
      const camArc = -0.32 + (0.45 * p + 0.55 * this.easeSpiralAccel(p)) * 1.15;
      this.snowRot.set(0.22, camArc + Math.sin(elapsed * 1.2) * 0.22, elapsed * (1.55 + p * 0.9));

      const camDist = THREE.MathUtils.lerp(this.isPortrait ? 8.2 : 6.4, this.isPortrait ? 5.3 : 4.0, easeOutCubic(p));
      const camY = Math.max(1.1, this.snowPos.y - THREE.MathUtils.lerp(0.65, 1.4, p));
      this.camPos.set(Math.sin(camArc) * camDist, camY, Math.cos(camArc) * camDist);
      this.camTarget.set(this.snowPos.x * 0.42, this.snowPos.y + 0.2, this.snowPos.z * 0.42);

      return {
        phase: 'spiral_ascent',
        snowflakePos: this.snowPos,
        snowflakeRot: this.snowRot,
        snowflakeScaleY: scaleY,
        snowflakeUniformScale: THREE.MathUtils.lerp(1.12, 0.96, p),
        ribbonDrawProgress: u,
        treeActive: 0,
        waterfallY: 8.2,
        waterfallActive: 0,
        postDropSec: -1,
        cameraOverride: !this.userTookControl,
        cameraPos: this.camPos,
        cameraTarget: this.camTarget,
        fovOffset: THREE.MathUtils.lerp(0, -3.2, p),
        chromaAmount: 0,
        radialBlur: 0,
        vignette: THREE.MathUtils.lerp(0.24, 0.36, p),
        bloomBoost: 0.06 * p * p,
        auroraDepthSoftness: 0.72,
        justHitBounce1: false,
        justHitBounce2: false,
        justStartMusic,
        justBeatDropped: false,
        justWaterfallHitIce: false,
        justStartCalligraphy: false,
        justCompleted: false,
        bounce1Spot: this.bounce1Spot,
        bounce2Spot: this.bounce2Spot,
      };
    }

    // 2. Crisp 0.22s Gravitational Inhale Contraction (beatMs - 220ms -> beatMs)
    if (tAudioMs < beatMs) {
      const p = (tAudioMs - inhaleStartMs) / Math.max(1, inhaleDurationMs);
      const snapP = this.easeInhaleSnap(p);
      this.snowPos.set(0, TREE_APEX_Y, 0);
      // Fast tight apex convergence spin right before supernova release
      this.snowRot.set(0.14 * (1 - snapP), 0.83, elapsed * (2.6 + snapP * 3.0));

      const camArc = 0.83;
      const camDist = THREE.MathUtils.lerp(this.isPortrait ? 5.3 : 4.0, this.isPortrait ? 4.65 : 3.45, snapP);
      this.camPos.set(Math.sin(camArc) * camDist, TREE_APEX_Y - THREE.MathUtils.lerp(1.4, 1.15, snapP), Math.cos(camArc) * camDist);
      this.camTarget.set(0, TREE_APEX_Y - 0.04, 0);

      return {
        phase: 'inhale',
        snowflakePos: this.snowPos,
        snowflakeRot: this.snowRot,
        snowflakeScaleY: 1.0,
        snowflakeUniformScale: THREE.MathUtils.lerp(0.96, 0.66, snapP),
        ribbonDrawProgress: 1.0,
        treeActive: 0,
        waterfallY: 8.2,
        waterfallActive: 0,
        postDropSec: -1,
        cameraOverride: !this.userTookControl,
        cameraPos: this.camPos,
        cameraTarget: this.camTarget,
        fovOffset: THREE.MathUtils.lerp(-3.2, -6.2, snapP),
        chromaAmount: 0,
        radialBlur: 0,
        vignette: THREE.MathUtils.lerp(0.36, 0.62, snapP),
        bloomBoost: THREE.MathUtils.lerp(0.06, 0.16, snapP),
        auroraDepthSoftness: 0.72 * (1 - snapP * 0.28),
        justHitBounce1: false,
        justHitBounce2: false,
        justStartMusic,
        justBeatDropped: false,
        justWaterfallHitIce: false,
        justStartCalligraphy: false,
        justCompleted: false,
        bounce1Spot: this.bounce1Spot,
        bounce2Spot: this.bounce2Spot,
      };
    }

    // 3. Beat-Drop GSAP Whip Pull-Back + 3-Layer Supernova + 0.68s Curl Waterfall Brush
    let justBeatDropped = false;
    if (!this.beatDropFired) {
      this.beatDropFired = true;
      justBeatDropped = true;
    }

    const tPostSec = (tAudioMs - beatMs) / 1000;
    // Scrub GSAP timeline deterministically to exact audio-locked post-drop seconds
    this.dropTimeline.time(Math.min(1.2, Math.max(0, tPostSec)));

    const wfDuration = 0.68;
    const wfP = Math.min(1, tPostSec / wfDuration);
    const waterfallY = THREE.MathUtils.lerp(7.55, -0.35, Math.pow(wfP, 1.06));
    const waterfallActive = tPostSec < 0.98 ? Math.max(0, 1 - Math.max(0, (tPostSec - 0.60) / 0.38)) : 0;

    let justWaterfallHitIce = false;
    let justStartCalligraphy = false;
    if (tPostSec >= 0.55 && !this.waterfallIceFired) {
      this.waterfallIceFired = true;
      justWaterfallHitIce = true;
    }
    if (tPostSec >= 0.55 && !this.calligraphyFired) {
      this.calligraphyFired = true;
      justStartCalligraphy = true;
    }

    // GSAP expo.out curved Whip Pull-Back from apex close-up -> full tree & black ice panorama
    const pullP = this.dropRig.pullP;
    const startArc = 0.83;
    const curArc = THREE.MathUtils.lerp(startArc, 0.0, pullP);
    const curDist = THREE.MathUtils.lerp(this.isPortrait ? 4.65 : 3.45, heroZ, pullP);
    const curY = THREE.MathUtils.lerp(TREE_APEX_Y - 1.15, heroY, pullP);
    const curTargetY = THREE.MathUtils.lerp(TREE_APEX_Y - 0.04, heroTargetY, pullP);

    // Single high-damping impact micro-impulse decaying strictly to ZERO within 0.18s
    let shakeX = 0;
    let shakeY = 0;
    if (tPostSec < 0.18) {
      const env = Math.pow(1 - tPostSec / 0.18, 2.3);
      shakeX = Math.sin(tPostSec * 38.0) * 0.16 * env;
      shakeY = Math.cos(tPostSec * 31.0) * 0.11 * env;
    }

    this.camPos.set(Math.sin(curArc) * curDist + shakeX, curY + shakeY, Math.cos(curArc) * curDist);
    this.camTarget.set(0, curTargetY, 0);

    // Permanent docked snowflake star at exact tree apex
    this.snowPos.set(0, TREE_APEX_Y, 0);
    this.snowRot.set(0, elapsed * 0.42, elapsed * 0.34, 'YXZ');

    let justCompleted = false;
    if (tPostSec >= 1.25 && !this.completedFired && !this.demoFreeze) {
      this.completedFired = true;
      this.active = false;
      justCompleted = true;
    }

    return {
      phase: justCompleted ? 'done' : 'supernova',
      snowflakePos: this.snowPos,
      snowflakeRot: this.snowRot,
      snowflakeScaleY: 1.0,
      snowflakeUniformScale: this.dropRig.starScale,
      ribbonDrawProgress: 1.0,
      treeActive: 1.0,
      waterfallY,
      waterfallActive,
      postDropSec: tPostSec,
      cameraOverride: !this.userTookControl && !justCompleted,
      cameraPos: this.camPos,
      cameraTarget: this.camTarget,
      fovOffset: this.dropRig.fovKick,
      chromaAmount: this.dropRig.chroma,
      radialBlur: this.dropRig.radialBlur,
      vignette: this.dropRig.vignette,
      bloomBoost: this.dropRig.bloomBoost,
      auroraDepthSoftness: this.dropRig.auroraSoft,
      justHitBounce1: false,
      justHitBounce2: false,
      justStartMusic,
      justBeatDropped,
      justWaterfallHitIce,
      justStartCalligraphy,
      justCompleted,
      bounce1Spot: this.bounce1Spot,
      bounce2Spot: this.bounce2Spot,
    };
  }

  private packPreBounce(
    phase: 'bounce_1' | 'bounce_2',
    scaleY: number,
    uniformScale: number,
    justHitBounce1: boolean,
    justHitBounce2: boolean
  ): IntroFrameState {
    return {
      phase,
      snowflakePos: this.snowPos,
      snowflakeRot: this.snowRot,
      snowflakeScaleY: scaleY,
      snowflakeUniformScale: uniformScale,
      ribbonDrawProgress: 0,
      treeActive: 0,
      waterfallY: 8.2,
      waterfallActive: 0,
      postDropSec: -1,
      cameraOverride: !this.userTookControl,
      cameraPos: this.camPos,
      cameraTarget: this.camTarget,
      fovOffset: 0,
      chromaAmount: 0,
      radialBlur: 0,
      vignette: 0.24,
      bloomBoost: 0,
      auroraDepthSoftness: 0.15,
      justHitBounce1,
      justHitBounce2,
      justStartMusic: false,
      justBeatDropped: false,
      justWaterfallHitIce: false,
      justStartCalligraphy: false,
      justCompleted: false,
      bounce1Spot: this.bounce1Spot,
      bounce2Spot: this.bounce2Spot,
    };
  }
}
