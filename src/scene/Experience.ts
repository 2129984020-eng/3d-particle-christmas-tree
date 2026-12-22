import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';

import {
  DEFAULT_SILENT_PALETTE,
  type ExperienceMode,
  type QualityProfile,
  type ShardConfig,
  type SnowParticleType,
  type ThemePalette,
} from '../types/config';
import { createPaletteColors, lerpPaletteColors, type PaletteColors } from '../utils/color';
import { detectQualityProfile, PerformanceGovernor } from '../utils/device';
import { AuroraDome } from './AuroraDome';
import { IceLake } from './IceLake';
import { StardustTree } from './StardustTree';
import { SnowflakeCrystal } from './SnowflakeCrystal';
import { SupernovaEffect } from './SupernovaEffect';
import { CalligraphyWriter } from './CalligraphyWriter';
import { AmbientSnow } from './AmbientSnow';
import { IntroDirector } from './IntroDirector';
import { PolaroidGallery } from './PolaroidGallery';
import { RadialBlurEffect } from './shaders/postShader';
import type { AudioEngine } from '../audio/audioEngine';

export interface ExperienceCallbacks {
  onModeChange?: (mode: ExperienceMode) => void;
  onStartMusicFromIntro?: () => void;
  onIntroBeatDrop?: () => void;
  onIntroComplete?: () => void;
  onOrnamentTap?: (ornamentIndex: number) => void;
  onTopStarTap?: () => void;
  onPolaroidFocusChange?: (focused: boolean, flipped: boolean) => void;
}

export class Experience {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  private readonly composer: EffectComposer;
  private readonly bloomEffect: BloomEffect;
  private readonly chromaEffect: ChromaticAberrationEffect;
  private readonly radialBlurEffect: RadialBlurEffect;
  private readonly vignetteEffect: VignetteEffect;
  private readonly toneMappingEffect: ToneMappingEffect;
  private readonly effectPass: EffectPass;
  private readonly chromaOffsetVec = new THREE.Vector2(0, 0);
  private gpuWarmedUp = false;
  private isWarmingUp = false;
  private pendingIntroStart = false;
  private criticalBurstWindow = false;
  private supernovaTailSec = -1;

  private readonly quality: QualityProfile;
  private readonly governor: PerformanceGovernor;
  private currentDpr: number;
  private readonly baseFov: number;

  private readonly currentPalette: PaletteColors;
  private targetPalette: PaletteColors;

  private readonly auroraDome: AuroraDome;
  private readonly iceLake: IceLake;
  private readonly snow: AmbientSnow;

  // Shard-only personalized 3D entities (null on bare root `/` -> 100% zero leakage)
  private readonly snowflake: SnowflakeCrystal | null = null;
  private readonly supernova: SupernovaEffect | null = null;
  private readonly tree: StardustTree | null = null;
  private readonly calligraphy: CalligraphyWriter | null = null;
  private readonly introDirector: IntroDirector | null = null;
  private readonly gallery: PolaroidGallery | null = null;

  private mode: ExperienceMode;
  private rafId = 0;
  private lastTimeMs = 0;
  private elapsed = 0;
  private isHidden = false;
  private snowflakeOpacityTarget = 1;
  private snowflakeOpacityCurrent = 1;

  // Pointer raycast & magnetic stardust wake
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcPointer = new THREE.Vector2(-99, -99);
  private readonly wakePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly wakeIntersect = new THREE.Vector3();
  private pointerDownPos = { x: 0, y: 0, time: 0 };
  private lastTap: { x: number; y: number; time: number; target: 'treeBody' | 'nebulaEmpty' } | null = null;
  private isHoveringCanvas = false;

  private externalCamGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly config: ShardConfig | null,
    private readonly basePath: string,
    private readonly audioEngine: AudioEngine | null,
    private readonly callbacks: ExperienceCallbacks = {}
  ) {
    this.canvas = canvas;
    this.quality = detectQualityProfile();
    this.currentDpr = this.quality.maxDpr;
    this.baseFov = this.quality.isPortrait ? 52 : 45;
    this.mode = config ? 'standby' : 'silent_root';

    const initialTheme: ThemePalette = config?.tracks[0]?.theme ?? DEFAULT_SILENT_PALETTE;
    this.currentPalette = createPaletteColors(initialTheme);
    this.targetPalette = createPaletteColors(initialTheme);

    // 1. Renderer (pmndrs postprocessing handles linear HDR + Neutral ToneMapping + sRGB output)
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.quality.tier === 'desktop',
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(this.currentPalette.bgTop, 1);

    // Enable Layer 1 on raycaster so invisible hit colliders never enter main render or ice reflection
    this.raycaster.layers.enable(1);

    // 2. Scene + lighting for 3D hexagonal crystal snowflake & micro-facets
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(this.currentPalette.bgHorizon.getHex(), 0.0145);

    const ambient = new THREE.AmbientLight('#d4e8ff', 0.85);
    const keyLight = new THREE.DirectionalLight('#ffffff', 1.65);
    keyLight.position.set(5, 11, 8);
    const rimLight = new THREE.DirectionalLight('#7ccaff', 1.15);
    rimLight.position.set(-7, 8, -6);
    const underReflectLight = new THREE.DirectionalLight('#4f90cc', 0.45);
    underReflectLight.position.set(0, -4, 4);
    this.scene.add(ambient, keyLight, rimLight, underReflectLight);

    // 3. Camera + silky OrbitControls
    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      160
    );
    const initZ = config ? (this.quality.isPortrait ? 13.8 : 10.6) : 13.8;
    const initY = config ? (this.quality.isPortrait ? 3.8 : 3.55) : 3.6;
    this.camera.position.set(0, initY, initZ);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, config ? 3.25 : 3.3, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.minDistance = 5.4;
    this.controls.maxDistance = 23.0;
    // Polar angle guard: prevents extreme top-down squash (Polaroids never collapse into thin white lines!)
    this.controls.minPolarAngle = 0.56;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.24;
    this.controls.update();

    // 4. Universal Environment (Silk Aurora Dome + Pure Black Mirror Ice Lake + Depth Snow)
    this.auroraDome = new AuroraDome(this.currentPalette);
    this.scene.add(this.auroraDome.group);

    this.iceLake = new IceLake(
      this.renderer,
      this.currentPalette,
      window.innerWidth,
      window.innerHeight,
      this.quality.reflectionScale
    );
    this.scene.add(this.iceLake.group);

    this.snow = new AmbientSnow(
      this.quality.snowParticles,
      config?.snowParticleType ?? 'fine_snow',
      this.currentPalette,
      this.currentDpr
    );
    this.scene.add(this.snow.points);

    // 5. Personalized Shard Stage (ONLY on valid `/s/<token>`)
    if (config) {
      const isMob = this.quality.tier === 'mobile';
      this.snowflake = new SnowflakeCrystal(this.currentPalette);
      this.scene.add(this.snowflake.root, this.snowflake.splashGroup);

      this.supernova = new SupernovaEffect(this.currentPalette, this.currentDpr, isMob);
      this.scene.add(this.supernova.group);

      this.tree = new StardustTree(
        this.quality.treeParticles,
        this.quality.ornamentCount,
        config.treeShape,
        this.currentPalette,
        this.currentDpr,
        isMob
      );
      this.scene.add(this.tree.group);

      this.calligraphy = new CalligraphyWriter(config.signature, initialTheme.accent);
      this.scene.add(this.calligraphy.group);

      if (document.fonts && document.fonts.ready) {
        const fontLoads = [
          document.fonts.load('400 132px "Great Vibes"'),
          document.fonts.load('400 44px "Cormorant Garamond"'),
          document.fonts.load('500 44px "Cormorant Garamond"'),
          document.fonts.load('italic 400 44px "Cormorant Garamond"'),
          document.fonts.load('400 24px "JetBrains Mono"'),
        ];
        Promise.allSettled(fontLoads)
          .then(() => document.fonts.ready)
          .then(() => {
            this.calligraphy?.refreshFont(this.targetPalette.accent.getStyle());
            this.calligraphy?.initTextures(this.renderer);
          });
      }

      this.introDirector = new IntroDirector(config.intro, config.treeShape, this.quality.isPortrait);
      this.auroraDome.setShowMoon(Boolean(config.tracks[0]?.showMoon));

      if (config.gallery?.enabled && config.gallery.items.length > 0) {
        this.gallery = new PolaroidGallery(
          this.basePath,
          config.gallery.items,
          this.quality.isPortrait,
          initialTheme.accent
        );
        this.scene.add(this.gallery.group);
      }
    }

    // 6. Cinema Post-Processing (pmndrs HalfFloat HDR + MipmapBloom + Edge Chroma + Radial Blur + Vignette + Neutral ToneMapping)
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
    });
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomEffect = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.92,
      luminanceSmoothing: 0.25,
      intensity: this.quality.bloomEnabled ? Math.min(0.62, initialTheme.bloomStrength * 1.05) : 0,
      radius: 0.72,
      levels: this.quality.tier === 'mobile' ? 5 : 6,
    });

    this.chromaEffect = new ChromaticAberrationEffect({
      offset: this.chromaOffsetVec,
      radialModulation: true,
      modulationOffset: 0.62,
    });

    this.radialBlurEffect = new RadialBlurEffect({
      radialBlur: 0.0,
      grainAmount: 0.0075,
    });

    this.vignetteEffect = new VignetteEffect({
      offset: 0.28,
      darkness: 0.34,
    });

    this.toneMappingEffect = new ToneMappingEffect({
      mode: ToneMappingMode.NEUTRAL,
    });

    this.effectPass = new EffectPass(
      this.camera,
      this.chromaEffect,
      this.radialBlurEffect,
      this.bloomEffect,
      this.vignetteEffect,
      this.toneMappingEffect
    );
    this.effectPass.dithering = true;
    this.composer.addPass(this.effectPass);
    this.composer.setSize(window.innerWidth, window.innerHeight, false);

    // 7. Adaptive 60fps Governor
    this.governor = new PerformanceGovernor((stage) => {
      if (stage === 1) {
        this.currentDpr = Math.max(1.0, this.currentDpr * 0.82);
        this.applyPixelRatio(this.currentDpr);
        this.iceLake.resize(window.innerWidth, window.innerHeight, this.quality.reflectionScale * 0.74);
      } else if (stage >= 2) {
        this.currentDpr = 1.0;
        this.applyPixelRatio(1.0);
        this.bloomEffect.intensity *= 0.8;
        this.iceLake.resize(window.innerWidth, window.innerHeight, 0.30);
      }
    });

    this.bindEvents();
    if (import.meta.env.DEV) {
      this.publishDebugHook();
    }
    this.startLoop();

    // Full GPU pre-warm pipeline in standby (zero quality/particle loss, zero explosion stutter!)
    void this.warmUpGpuPipeline();
  }

  private async warmUpGpuPipeline(): Promise<void> {
    this.isWarmingUp = true;
    // Render one clean standby frame first so the canvas is never blank while compiling async
    this.controls.update();
    this.auroraDome.update(0.016, 0, this.currentPalette, 0.05, this.camera.position);
    this.snow.update(0.016, 0, this.currentPalette, 0.05);
    this.snowflake?.update(0.016, 0, this.currentPalette, 0.05, this.camera);
    this.iceLake.update(0.016, 0, this.currentPalette);
    this.iceLake.renderReflection(this.renderer, this.scene, this.camera);
    this.composer.render(0.016);

    // 1. Pre-upload all existing CanvasTextures & font textures to VRAM
    this.snowflake?.initTextures(this.renderer);
    this.calligraphy?.initTextures(this.renderer);
    this.gallery?.initTextures(this.renderer);

    // 2. Temporarily make all deferred subsystems visible at invisible tiny scale/opacity
    const restores: Array<() => void> = [];
    if (this.supernova) restores.push(this.supernova.prepareWarmup());
    if (this.tree) restores.push(this.tree.prepareWarmup());
    if (this.calligraphy) restores.push(this.calligraphy.prepareWarmup());
    if (this.gallery) restores.push(this.gallery.prepareWarmup());
    if (this.snowflake) restores.push(this.snowflake.prepareWarmup());
    restores.push(this.auroraDome.prepareWarmup());

    // Ensure radial blur & chroma branches are also compiled into GPU PSO
    const prevBlur = this.radialBlurEffect.radialBlur;
    const prevChromaX = this.chromaOffsetVec.x;
    const prevChromaY = this.chromaOffsetVec.y;
    this.radialBlurEffect.radialBlur = 0.001;
    this.chromaOffsetVec.set(0.0001, 0.0001);

    try {
      await this.renderer.compileAsync(this.scene, this.camera);
      // 2 silent warmup frames compile reflection + HalfFloat composer PSOs and bind all VAOs
      this.iceLake.renderReflection(this.renderer, this.scene, this.camera);
      this.composer.render(0.016);
      this.iceLake.renderReflection(this.renderer, this.scene, this.camera);
      this.composer.render(0.016);
      this.renderer.getContext().flush();
    } catch {
      // Fallback gracefully if context lost during teardown
    } finally {
      this.radialBlurEffect.radialBlur = prevBlur;
      this.chromaOffsetVec.set(prevChromaX, prevChromaY);
      for (const restore of restores) {
        restore();
      }
      this.isWarmingUp = false;
      this.gpuWarmedUp = true;
      this.lastTimeMs = performance.now();
    }

    if (this.pendingIntroStart) {
      this.pendingIntroStart = false;
      this.startIntroSequence();
    }

    // Begin async Polaroid WebP preload right away so Nebula switch is also zero-hitch
    if (this.gallery) {
      this.gallery.ensureLoaded();
    }
  }

  private applyPixelRatio(dpr: number): void {
    this.renderer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight, false);
    this.snow.setPixelRatio(dpr);
    this.tree?.setPixelRatio(dpr);
    this.supernova?.setPixelRatio(dpr);
  }

  private getInteractiveTreeMeshes(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    if (this.snowflake && this.mode === 'tree') list.push(this.snowflake.hitMesh);
    if (this.tree && this.mode === 'tree') list.push(...this.tree.interactiveMeshes);
    return list;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.controls.addEventListener('start', () => {
      this.introDirector?.yieldCameraToUser();
      this.externalCamGoal = null;
    });

    this.canvas.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.canvas.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    this.canvas.addEventListener('pointerup', this.onPointerUp, { passive: true });
    this.canvas.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
  }

  private onVisibilityChange = (): void => {
    this.isHidden = document.hidden;
    if (!this.isHidden) {
      this.lastTimeMs = performance.now();
    }
  };

  private onResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h, false);
    this.iceLake.resize(w, h);
  };

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.ndcPointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.ndcPointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private projectPointerToTreePlane(): THREE.Vector3 | null {
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    this.wakePlane.setFromNormalAndCoplanarPoint(camDir.negate(), new THREE.Vector3(0, 3.3, 0));
    this.raycaster.setFromCamera(this.ndcPointer, this.camera);
    if (this.raycaster.ray.intersectPlane(this.wakePlane, this.wakeIntersect)) {
      if (this.wakeIntersect.y >= 0.1 && this.wakeIntersect.y <= 8.2 && this.wakeIntersect.length() < 12) {
        return this.wakeIntersect;
      }
    }
    return null;
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.tree || this.mode === 'standby' || this.mode === 'silent_root') return;
    this.updateNdc(e.clientX, e.clientY);
    this.isHoveringCanvas = true;

    if (e.pointerType === 'mouse') {
      const hit = this.projectPointerToTreePlane();
      this.tree.setPointerWake(this.mode === 'nebula' && this.gallery?.getFocusedIndex() !== null ? null : hit, 0.016);
      this.raycaster.setFromCamera(this.ndcPointer, this.camera);

      if (this.mode === 'nebula' && this.gallery) {
        const gHits = this.raycaster.intersectObjects(this.gallery.hitMeshes, false);
        if (gHits.length > 0) {
          const idx = gHits[0].object.userData.polaroidIndex;
          this.gallery.setHoveredIndex(typeof idx === 'number' ? idx : null);
          this.canvas.style.cursor = 'pointer';
          return;
        }
        this.gallery.setHoveredIndex(null);
      }

      const hits = this.raycaster.intersectObjects(this.getInteractiveTreeMeshes(), false);
      this.canvas.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    }
  };

  private onPointerLeave = (): void => {
    this.isHoveringCanvas = false;
    this.tree?.setPointerWake(null, 0.016);
    this.canvas.style.cursor = 'default';
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!e.isPrimary) {
      this.lastTap = null;
      return;
    }
    this.pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now() };
    this.updateNdc(e.clientX, e.clientY);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!e.isPrimary || !this.tree || this.mode === 'standby' || this.mode === 'silent_root') return;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    const now = performance.now();
    const elapsedTap = now - this.pointerDownPos.time;
    const moved = Math.hypot(dx, dy);

    const isTouch = e.pointerType === 'touch';
    const maxTapDrift = isTouch ? 14 : 10;

    // Drag/orbit guard: prevents dragging from ever triggering a tap or double-tap
    if (moved >= maxTapDrift || elapsedTap >= 360) {
      this.lastTap = null;
      return;
    }

    // Touch double-tap relaxed to 28px / 340ms; mouse kept crisp at 16px / 300ms
    const dblTapMaxMs = isTouch ? 340 : 300;
    const dblTapMaxDist = isTouch ? 28 : 16;
    const isDoubleTap =
      this.lastTap !== null &&
      now - this.lastTap.time < dblTapMaxMs &&
      Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < dblTapMaxDist;

    this.updateNdc(e.clientX, e.clientY);
    this.raycaster.setFromCamera(this.ndcPointer, this.camera);

    // Priority 1: Nebula Polaroid Gallery mode
    if (this.mode === 'nebula' && this.gallery) {
      const gHits = this.raycaster.intersectObjects(this.gallery.hitMeshes, false);
      if (gHits.length > 0) {
        this.lastTap = null;
        const idx = gHits[0].object.userData.polaroidIndex;
        if (typeof idx === 'number') {
          const action = this.gallery.handleCardClick(idx);
          this.audioEngine?.playWindChime(idx + 2);
          this.controls.autoRotate = false;
          this.callbacks.onPolaroidFocusChange?.(true, action === 'flipped');
          return;
        }
      } else if (this.gallery.getFocusedIndex() !== null) {
        // Single tap on empty space while inspecting a card -> close card first, never accidentally exit nebula
        this.lastTap = null;
        this.unfocusPolaroid();
        return;
      } else {
        // No card focused -> double-tap empty space smoothly gathers back into Christmas tree!
        if (isDoubleTap && this.lastTap?.target === 'nebulaEmpty') {
          this.lastTap = null;
          this.setNebulaMode(false);
          this.audioEngine?.playWindChime(5);
          return;
        }
        this.lastTap = { x: e.clientX, y: e.clientY, time: now, target: 'nebulaEmpty' };
        return;
      }
    }

    // Priority 2: Top hexagonal snowflake or crystal ornaments (never count as tree-body double-tap)
    const hits = this.raycaster.intersectObjects(this.getInteractiveTreeMeshes(), false);
    if (hits.length > 0) {
      this.lastTap = null;
      const data = hits[0].object.userData;
      if (data.interactive === 'topStar') {
        this.triggerTopStarShower();
        return;
      }
      if (data.interactive === 'ornament' && typeof data.ornamentIndex === 'number') {
        this.tree.triggerOrnamentFirework(data.ornamentIndex, this.currentPalette.ornament);
        this.audioEngine?.playWindChime(data.ornamentIndex);
        this.callbacks.onOrnamentTap?.(data.ornamentIndex);
        return;
      }
    }

    // Priority 3: Tree mode double-tap on treeBodyHitMesh -> smoothly unfold into Nebula Polaroid Gallery
    if (this.mode === 'tree' && this.gallery) {
      const bodyHits = this.raycaster.intersectObject(this.tree.treeBodyHitMesh, false);
      if (bodyHits.length > 0) {
        if (isDoubleTap && this.lastTap?.target === 'treeBody') {
          this.lastTap = null;
          this.setNebulaMode(true);
          this.audioEngine?.playWindChime(3);
          return;
        }
        this.lastTap = { x: e.clientX, y: e.clientY, time: now, target: 'treeBody' };
        this.tree.pulsePointerAt(bodyHits[0].point);
        return;
      }
    }

    this.lastTap = null;

    // Single tap near tree body -> gentle stardust pulse ripple
    const planeHit = this.projectPointerToTreePlane();
    if (planeHit && Math.hypot(planeHit.x, planeHit.z) < 3.4) {
      this.tree.pulsePointerAt(planeHit);
    }
  };

  public triggerTopStarShower(): void {
    if (!this.snowflake) return;
    this.snowflake.triggerBurst(1.25);
    this.auroraDome.triggerMeteorShower(this.currentPalette.shockwave, 11);
    this.iceLake.triggerRipple(2, 0, 0, 0.95, 6.2);
    this.audioEngine?.playWindChime(4);
    this.callbacks.onTopStarTap?.();
  }

  public startIntroSequence(): void {
    if (!this.config || !this.tree || !this.introDirector) return;
    if (this.isWarmingUp) {
      this.pendingIntroStart = true;
      return;
    }
    this.pendingIntroStart = false;
    this.setMode('intro');
    this.tree.setNebulaMode(false);
    this.gallery?.setActive(false);
    this.gallery?.ensureLoaded();
    this.callbacks.onPolaroidFocusChange?.(false, false);
    this.calligraphy?.resetHidden();
    this.iceLake.resetRipples();
    this.snowflakeOpacityTarget = 1.0;
    this.snowflakeOpacityCurrent = 1.0;
    this.supernovaTailSec = -1;
    this.introDirector.start();
  }

  public applySkin(theme: ThemePalette, snowType: SnowParticleType, showMoon: boolean): void {
    this.targetPalette = createPaletteColors(theme);
    this.snow.setType(snowType);
    this.auroraDome.setShowMoon(showMoon);
    this.auroraDome.triggerAuroraBoost(0.28);
    this.calligraphy?.refreshFont(theme.accent);
    this.calligraphy?.initTextures(this.renderer);
  }

  public setNebulaMode(enabled: boolean): void {
    if (!this.tree) return;
    this.tree.setNebulaMode(enabled);
    this.gallery?.setActive(enabled);
    this.setMode(enabled ? 'nebula' : 'tree');
    this.calligraphy?.setTargetOpacity(enabled ? 0.0 : 1.0);
    this.snowflakeOpacityTarget = enabled ? 0.0 : 1.0;

    // Tighten polar angle in photo mode (0.64 rad ~= 37 deg) so Polaroids always display face-on cleanly
    this.controls.minPolarAngle = enabled ? 0.64 : 0.56;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    if (enabled) {
      const dist = this.quality.isPortrait ? 16.4 : 14.0;
      const y = this.quality.isPortrait ? 4.2 : 3.9;
      this.setCameraGoal(new THREE.Vector3(0, y, dist), new THREE.Vector3(0, 3.35, 0));
      this.controls.autoRotate = true;
    } else {
      this.callbacks.onPolaroidFocusChange?.(false, false);
      const dist = this.quality.isPortrait ? 17.4 : 14.8;
      const y = this.quality.isPortrait ? 4.05 : 3.72;
      this.setCameraGoal(new THREE.Vector3(0, y, dist), new THREE.Vector3(0, this.quality.isPortrait ? 3.55 : 3.44, 0));
      this.controls.autoRotate = true;
    }
  }

  public unfocusPolaroid(): void {
    if (this.gallery?.unfocusCard()) {
      this.controls.autoRotate = true;
      this.callbacks.onPolaroidFocusChange?.(false, false);
    }
  }

  public focusPolaroid(index: number): void {
    if (!this.gallery) return;
    if (this.mode !== 'nebula') {
      this.setNebulaMode(true);
    }
    const action = this.gallery.handleCardClick(index);
    this.controls.autoRotate = false;
    this.callbacks.onPolaroidFocusChange?.(true, action === 'flipped');
  }

  public warmGalleryTextures(): void {
    this.gallery?.ensureLoaded();
  }

  public setMode(next: ExperienceMode): void {
    this.mode = next;
    this.callbacks.onModeChange?.(next);
  }

  public getMode(): ExperienceMode {
    return this.mode;
  }

  public setCameraGoal(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.externalCamGoal = { pos: pos.clone(), target: target.clone() };
  }

  public jumpToSettledTree(): void {
    if (!this.tree || !this.introDirector || !this.snowflake) return;
    const done = this.introDirector.forceComplete(this.elapsed);
    this.tree.setRevealState({
      treeActive: 1,
      waterfallY: -1.0,
      waterfallActive: 0,
      ribbonDrawProgress: 1,
    });
    this.snowflake.root.position.copy(done.snowflakePos);
    this.snowflake.root.rotation.copy(done.snowflakeRot);
    this.snowflake.setSquashStretch(1.0, done.snowflakeUniformScale);
    this.snowflakeOpacityTarget = 1.0;
    this.snowflakeOpacityCurrent = 1.0;
    this.supernovaTailSec = -1;
    this.supernova?.setPostDropTime(-1, this.currentPalette);
    this.calligraphy?.showCompletedImmediate();

    const heroZ = this.quality.isPortrait ? 17.4 : 14.8;
    const heroY = this.quality.isPortrait ? 4.05 : 3.72;
    this.camera.position.set(0, heroY, heroZ);
    this.controls.target.set(0, this.quality.isPortrait ? 3.55 : 3.44, 0);
    this.controls.minPolarAngle = 0.56;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.update();

    this.setMode('tree');
  }

  private startLoop(): void {
    this.lastTimeMs = performance.now();
    const tick = (nowMs: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      if (this.isHidden || this.isWarmingUp) return;

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
      this.lastTimeMs = nowMs;
      this.elapsed += dt;

      this.governor.recordFrame(dt, nowMs);
      this.step(dt);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private step(dt: number): void {
    // 1. Smooth color palette interpolation across 1.0s Crossfade skin transitions
    lerpPaletteColors(this.currentPalette, this.targetPalette, Math.min(1, dt * 2.1));
    this.renderer.setClearColor(this.currentPalette.bgTop, 1);
    (this.scene.fog as THREE.FogExp2).color.copy(this.currentPalette.bgHorizon);
    this.currentPalette.fog.copy(this.currentPalette.bgHorizon);

    // 2. Real-time Web Audio spectrum
    const audioMetrics = this.audioEngine
      ? this.audioEngine.sampleMetrics(this.elapsed)
      : { low: 0.05, mid: 0.04, high: 0.03, energy: 0.04, bars: [0.08] };

    let fovOffset = 0;
    let chromaAmount = 0;
    let radialBlur = 0;
    let vignette = 0.26;
    let bloomBoost = 0;
    this.criticalBurstWindow = false;

    // 3. Drive V2 Snowflake / Intro / Settled States
    if (this.mode === 'standby' && this.introDirector && this.snowflake && this.tree) {
      const st = this.introDirector.getStandbyState(this.elapsed);
      this.snowflake.root.position.copy(st.snowflakePos);
      this.snowflake.root.rotation.copy(st.snowflakeRot);
      this.snowflake.setSquashStretch(1.0, st.snowflakeUniformScale);
      this.tree.setRevealState({
        treeActive: 0,
        waterfallY: 8.2,
        waterfallActive: 0,
        ribbonDrawProgress: 0,
      });
      this.supernovaTailSec = -1;
      this.supernova?.setPostDropTime(-1, this.currentPalette);
      this.auroraDome.setDepthSoftness(0);
      this.controls.autoRotate = true;
      this.controls.autoRotateSpeed = 0.14;
      vignette = st.vignette;
    } else if (this.mode === 'intro' && this.introDirector && this.snowflake && this.tree) {
      const audioMs = this.audioEngine ? this.audioEngine.getCurrentTimeMs() : null;
      const st = this.introDirector.update(this.elapsed, audioMs);

      this.snowflake.root.position.copy(st.snowflakePos);
      this.snowflake.root.rotation.copy(st.snowflakeRot);
      this.snowflake.setSquashStretch(st.snowflakeScaleY, st.snowflakeUniformScale);

      this.tree.setRevealState({
        treeActive: st.treeActive,
        waterfallY: st.waterfallY,
        waterfallActive: st.waterfallActive,
        ribbonDrawProgress: st.ribbonDrawProgress,
      });

      this.supernova?.setPostDropTime(st.postDropSec, this.currentPalette);
      this.auroraDome.setDepthSoftness(st.auroraDepthSoftness);

      fovOffset = st.fovOffset;
      chromaAmount = st.chromaAmount;
      radialBlur = st.radialBlur;
      vignette = st.vignette;
      bloomBoost = st.bloomBoost;
      this.criticalBurstWindow = st.phase === 'inhale' || (st.phase === 'supernova' && st.postDropSec < 0.85);

      if (st.justHitBounce1) {
        this.iceLake.triggerRipple(0, st.bounce1Spot.x, st.bounce1Spot.z, 1.05, 3.3);
        this.snowflake.triggerIceSplash(st.bounce1Spot.x, st.bounce1Spot.z, this.currentPalette.treeCore);
        this.audioEngine?.playCrystalDropChime(1);
      }
      if (st.justHitBounce2) {
        this.iceLake.triggerRipple(1, st.bounce2Spot.x, st.bounce2Spot.z, 1.15, 3.6);
        this.snowflake.triggerIceSplash(st.bounce2Spot.x, st.bounce2Spot.z, this.currentPalette.treeCore);
        this.audioEngine?.playCrystalDropChime(2);
      }
      if (st.justStartMusic) {
        this.callbacks.onStartMusicFromIntro?.();
      }
      if (st.justBeatDropped) {
        this.supernovaTailSec = 0.001;
        this.snowflake.triggerBurst(1.45);
        this.auroraDome.triggerAuroraBoost(0.95);
        this.callbacks.onIntroBeatDrop?.();
      }
      if (st.postDropSec > 0) {
        this.supernovaTailSec = st.postDropSec;
      }
      if (st.justWaterfallHitIce) {
        this.iceLake.triggerRipple(2, 0, 0, 0.92, 5.8);
      }
      if (st.justStartCalligraphy) {
        this.calligraphy?.startWriting();
      }
      if (st.cameraOverride) {
        this.camera.position.lerp(st.cameraPos, Math.min(1, dt * 13));
        this.controls.target.lerp(st.cameraTarget, Math.min(1, dt * 13));
        this.controls.autoRotate = false;
      }
      if (st.justCompleted) {
        this.setMode('tree');
        this.controls.autoRotate = true;
        this.callbacks.onIntroComplete?.();
        window.setTimeout(() => this.warmGalleryTextures(), 900);
      }
    } else if (this.mode === 'silent_root') {
      this.controls.autoRotate = true;
      this.controls.autoRotateSpeed = 0.18;
      this.auroraDome.setDepthSoftness(0);
    } else {
      // Settled Tree or Nebula Polaroid Gallery mode
      this.auroraDome.setDepthSoftness(0);
      if (this.snowflake) {
        this.snowflake.root.position.set(0, 7.36, 0);
        // Always face camera azimuth with gentle ±24° crystal facet sway + graceful Z-axis snowflake spin
        // so all 6 dendritic ice arms remain razor-crisp and never flatten edge-on during 360° orbit!
        const camYaw = Math.atan2(this.camera.position.x, this.camera.position.z);
        this.snowflake.root.rotation.set(
          Math.sin(this.elapsed * 0.9) * 0.12,
          camYaw + Math.sin(this.elapsed * 0.65) * 0.36,
          this.elapsed * 0.34,
          'YXZ'
        );
        this.snowflake.setSquashStretch(1.0, 0.96);
      }
      // Allow Layer-3 supernova snow-mist diffusion to linger & fade seamlessly into AmbientSnow (1.25s -> 2.65s)
      if (this.supernovaTailSec > 0 && this.supernovaTailSec < 2.65 && this.mode === 'tree') {
        this.supernovaTailSec += dt;
        this.supernova?.setPostDropTime(this.supernovaTailSec, this.currentPalette);
      } else {
        this.supernovaTailSec = -1;
        this.supernova?.setPostDropTime(-1, this.currentPalette);
      }
      const isFocusedCard = this.gallery?.getFocusedIndex() !== null;
      this.controls.autoRotate = !isFocusedCard;
      this.controls.autoRotateSpeed = this.mode === 'nebula' ? 0.14 : 0.30;
    }

    // Smooth snowflake fade in/out for Nebula Gallery
    if (this.snowflake) {
      this.snowflakeOpacityCurrent += (this.snowflakeOpacityTarget - this.snowflakeOpacityCurrent) * Math.min(1, dt * 4.5);
      this.snowflake.setOpacity(this.snowflakeOpacityCurrent);
    }

    // Smooth camera goal transitions (Nebula / Tree)
    if (this.externalCamGoal && this.mode !== 'intro') {
      this.camera.position.lerp(this.externalCamGoal.pos, Math.min(1, dt * 4.2));
      this.controls.target.lerp(this.externalCamGoal.target, Math.min(1, dt * 4.8));
      if (
        this.camera.position.distanceTo(this.externalCamGoal.pos) < 0.04 &&
        this.controls.target.distanceTo(this.externalCamGoal.target) < 0.04
      ) {
        this.externalCamGoal = null;
      }
    }

    const desiredFov = this.baseFov + fovOffset;
    if (Math.abs(this.camera.fov - desiredFov) > 0.02) {
      this.camera.fov = desiredFov;
      this.camera.updateProjectionMatrix();
    }

    this.controls.update();

    // 4. Update all 3D subsystems
    this.auroraDome.update(dt, this.elapsed, this.currentPalette, audioMetrics.low, this.camera.position);
    this.snow.update(dt, this.elapsed, this.currentPalette, audioMetrics.low);
    this.snowflake?.update(dt, this.elapsed, this.currentPalette, audioMetrics.low, this.camera);
    this.tree?.update(dt, this.elapsed, this.currentPalette, audioMetrics.low, audioMetrics.high);
    this.calligraphy?.update(dt, this.elapsed, this.currentPalette, this.camera.position);
    this.gallery?.update(dt, this.elapsed, this.camera, this.currentPalette);
    this.iceLake.update(dt, this.elapsed, this.currentPalette);

    if (!this.isHoveringCanvas && this.tree) {
      this.tree.setPointerWake(null, dt);
    }

    // Staggered Polaroid texture uploads (max 1/frame, paused during critical beat-drop burst)
    this.gallery?.processPendingUploads(this.renderer, !this.criticalBurstWindow);

    // 5. Post-processing parameters (pmndrs unified EffectPass: crisp HDR bloom + Neutral ToneMapping)
    if (this.quality.bloomEnabled) {
      const baseBloom = Math.min(0.66, this.currentPalette.bloomStrength * 1.12);
      const nebulaDamp = this.mode === 'nebula' ? 0.52 : 1.0;
      this.bloomEffect.intensity = (baseBloom + audioMetrics.low * 0.12 + bloomBoost * 2.15) * nebulaDamp;
    } else {
      this.bloomEffect.intensity = 0;
    }

    const chromaScale = chromaAmount * 0.85;
    this.chromaOffsetVec.set(chromaScale, chromaScale * 0.58);
    this.radialBlurEffect.radialBlur = radialBlur;
    this.radialBlurEffect.time = this.elapsed;
    this.vignetteEffect.darkness = THREE.MathUtils.clamp(vignette * 1.32, 0.18, 0.78);

    // 6. Real-time planar mirror ice reflection + final cinema composite render
    this.iceLake.renderReflection(this.renderer, this.scene, this.camera);
    this.composer.render(dt);
  }

  private publishDebugHook(): void {
    if (!import.meta.env.DEV) return;
    // Non-sensitive technical inspection API ONLY (DEV builds only, zero tokens or private strings)
    (window as unknown as Record<string, unknown>).__WINTER_STAGE__ = {
      getStats: () => ({
        mode: this.mode,
        tier: this.quality.tier,
        fps: this.governor.currentFps,
        dpr: this.currentDpr,
        particleCount: this.tree ? this.quality.treeParticles : 0,
        snowCount: this.quality.snowParticles,
        hasTree: Boolean(this.tree),
        gpuWarmedUp: this.gpuWarmedUp,
      }),
      jumpToSettledTree: () => this.jumpToSettledTree(),
      triggerTopStarShower: () => this.triggerTopStarShower(),
      setNebulaMode: (enabled: boolean) => this.setNebulaMode(enabled),
      focusPolaroid: (index: number) => this.focusPolaroid(index),
      unfocusPolaroid: () => this.unfocusPolaroid(),
      setCameraOrbit: (azimuthRad: number, polarRad: number, dist?: number) => {
        this.externalCamGoal = null;
        this.controls.autoRotate = false;
        const r = dist ?? this.camera.position.distanceTo(this.controls.target);
        const clampedPolar = THREE.MathUtils.clamp(polarRad, this.controls.minPolarAngle, this.controls.maxPolarAngle);
        const t = this.controls.target;
        this.camera.position.set(
          t.x + r * Math.sin(clampedPolar) * Math.sin(azimuthRad),
          t.y + r * Math.cos(clampedPolar),
          t.z + r * Math.sin(clampedPolar) * Math.cos(azimuthRad)
        );
        this.controls.update();
      },
      auditIntroFrame: (params: { preMs?: number; audioMs?: number }) => {
        if (!this.introDirector) return;
        this.setMode('intro');
        this.calligraphy?.resetHidden();
        this.iceLake.resetRipples();
        this.introDirector.freezeForAudit(params);
        // Snap camera immediately for crisp deterministic audit screenshot
        const st = this.introDirector.update(this.elapsed, params.audioMs ?? null);
        this.camera.position.copy(st.cameraPos);
        this.controls.target.copy(st.cameraTarget);
        this.controls.update();
        if (st.justHitBounce2) {
          this.iceLake.triggerRipple(1, st.bounce2Spot.x, st.bounce2Spot.z, 1.2, 3.6);
          this.snowflake?.triggerIceSplash(st.bounce2Spot.x, st.bounce2Spot.z, this.currentPalette.treeCore);
        }
        if (st.justBeatDropped) {
          this.snowflake?.triggerBurst(1.45);
          this.auroraDome.triggerAuroraBoost(0.95);
        }
        this.supernova?.setPostDropTime(st.postDropSec, this.currentPalette);
      },
    };
  }

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.controls.dispose();
    this.auroraDome.dispose();
    this.iceLake.dispose();
    this.snow.dispose();
    this.snowflake?.dispose();
    this.supernova?.dispose();
    this.tree?.dispose();
    this.calligraphy?.dispose();
    this.gallery?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
