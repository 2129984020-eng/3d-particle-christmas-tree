import * as THREE from 'three';
import { treeParticleFragmentShader, treeParticleVertexShader } from './shaders/treeParticleShader';
import { RibbonStrand } from './RibbonStrand';
import type { PaletteColors } from '../utils/color';
import type { TreeShapeType } from '../types/config';

interface FireworkBurst {
  points: THREE.Points;
  velocities: Float32Array;
  basePositions: Float32Array;
  material: THREE.PointsMaterial;
  age: number;
  lifetime: number;
  active: boolean;
}

export interface OrnamentRecord {
  index: number;
  hitMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  nebulaPos: THREE.Vector3;
  currentPos: THREE.Vector3;
  phase: number;
  sparkBoost: number;
}

const ornamentCrystalVertexShader = /* glsl */ `
attribute float aOpacity;
attribute float aSpark;
attribute float aPhase;

varying vec3 vViewPos;
varying vec3 vLocalPos;
varying float vOpacity;
varying float vSpark;
varying float vPhase;

void main() {
  vLocalPos = position;
  vOpacity = aOpacity;
  vSpark = aSpark;
  vPhase = aPhase;

  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vViewPos = mvPos.xyz;
  gl_Position = projectionMatrix * mvPos;
}
`;

/**
 * Lightweight zero-transmission high-refraction ice crystal ornament shader:
 * Uses screen-space geometric facet normals + physical Fresnel edge refraction +
 * dual specular glints, rendering all ornaments in 1 instanced draw call with
 * ZERO transmission RenderTarget allocation and ZERO per-ornament shader clones.
 */
const ornamentCrystalFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vViewPos;
varying vec3 vLocalPos;
varying float vOpacity;
varying float vSpark;
varying float vPhase;

uniform vec3 uColor;
uniform vec3 uCoreColor;
uniform float uTime;
uniform float uBeatLow;

void main() {
  if (vOpacity <= 0.008) discard;

  // Razor-sharp flat diamond facet normal without extra vertex attribute overhead
  vec3 N = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
  vec3 V = normalize(-vViewPos);
  if (dot(N, V) < 0.0) N = -N;

  vec3 L1 = normalize(vec3(0.45, 0.78, 0.56));
  vec3 L2 = normalize(vec3(-0.62, 0.52, -0.45));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0);
  float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 28.0);

  // High-index ice crystal Fresnel rim refraction
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, 2.35);

  // Delicate internal caustic shimmer
  float shimmer = 0.85 + 0.15 * sin(uTime * 3.1 + vPhase * 5.0 + vLocalPos.y * 18.0);

  vec3 baseIce = mix(uColor * 0.58, uCoreColor * 1.15, fresnel * 0.82 + diff1 * 0.25);
  vec3 emissive = uColor * (0.44 + uBeatLow * 0.42 + vSpark * 2.25) * shimmer;
  vec3 specular = mix(uCoreColor, vec3(1.0), 0.78) * (spec1 * 1.45 + spec2 * 0.72 + fresnel * 0.65);

  vec3 col = baseIce * (0.42 + diff1 * 0.58 + diff2 * 0.28) + emissive + specular;
  float alpha = clamp((0.52 + fresnel * 0.44 + spec1 * 0.35 + vSpark * 0.3) * vOpacity, 0.0, 0.96);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * V2 Micron-Scale Frosted Diamond Tree + Single 5.5-Turn Sharp Luminous Ribbon.
 * Eliminates coarse sand dots & base glow disc; embraces inner-bright/outer-soft
 * alpine frost mist with waterfall top-to-bottom illumination & nebula morphing.
 */
export class StardustTree {
  public readonly group = new THREE.Group();
  public readonly interactiveMeshes: THREE.Object3D[] = [];
  public readonly treeBodyHitMesh: THREE.Mesh;
  public readonly ribbon: RibbonStrand;

  private readonly particleMaterial: THREE.ShaderMaterial;
  private readonly particlePoints: THREE.Points;

  private readonly ornaments: OrnamentRecord[] = [];
  private readonly ornamentInstancedMesh: THREE.InstancedMesh;
  private readonly ornamentMat: THREE.ShaderMaterial;
  private readonly ornamentOpacityAttr: THREE.InstancedBufferAttribute;
  private readonly ornamentSparkAttr: THREE.InstancedBufferAttribute;
  private readonly ornamentHitGroup = new THREE.Group();
  private readonly tmpDummy = new THREE.Object3D();
  private readonly fireworks: FireworkBurst[] = [];

  private readonly pointerPos = new THREE.Vector3(0, -100, 0);
  private readonly prevPointerPos = new THREE.Vector3(0, -100, 0);
  private readonly pointerVel = new THREE.Vector3();
  private pointerActive = 0;
  private pointerTargetActive = 0;

  private nebulaMix = 0;
  private nebulaTarget = 0;
  private treeActive = 0;
  private waterfallY = 8.0;
  private waterfallActive = 0;
  private ribbonDrawProgress = 0;

  constructor(
    particleCount: number,
    ornamentCount: number,
    shape: TreeShapeType,
    palette: PaletteColors,
    pixelRatio: number,
    isMobile: boolean
  ) {
    // 1. High-density micron-scale diamond frost tree
    const geometry = this.buildMicronTreeGeometry(particleCount, shape);
    const densityComp =
      particleCount > 35000 ? 1.0 : Math.min(1.62, (52000 / Math.max(14000, particleCount)) * 0.72);

    this.particleMaterial = new THREE.ShaderMaterial({
      vertexShader: treeParticleVertexShader,
      fragmentShader: treeParticleFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uSizeScale: { value: particleCount > 35000 ? 1.0 : 1.12 },
        uDensityCompensation: { value: densityComp },
        uTreeActive: { value: 0 },
        uWaterfallY: { value: 8.0 },
        uWaterfallActive: { value: 0 },
        uNebulaMix: { value: 0 },
        uBeatLow: { value: 0 },
        uBeatHigh: { value: 0 },
        uPointerPos: { value: this.pointerPos },
        uPointerVel: { value: this.pointerVel },
        uPointerActive: { value: 0 },
        uColorCore: { value: palette.treeCore.clone() },
        uColorPrimary: { value: palette.treePrimary.clone() },
        uColorSecondary: { value: palette.treeSecondary.clone() },
      },
    });

    this.particlePoints = new THREE.Points(geometry, this.particleMaterial);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 2;
    this.group.add(this.particlePoints);

    // 2. Single ultra-fine 5.5-turn sharp luminous ribbon around the outer cone
    this.ribbon = new RibbonStrand(shape, palette, pixelRatio, isMobile);
    this.group.add(this.ribbon.group);

    // 2b. Invisible conical tree body collider for double-tap Tree -> Nebula switching
    // Assigned strictly to Layer 1 so it NEVER renders into main view or IceLake reflection!
    const colliderBaseR = shape === 'crystal_pine' ? 2.86 : shape === 'double_helix' ? 2.74 : 2.94;
    const bodyConeGeo = new THREE.ConeGeometry(colliderBaseR, 7.1, 20, 1, false);
    const bodyConeMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.treeBodyHitMesh = new THREE.Mesh(bodyConeGeo, bodyConeMat);
    this.treeBodyHitMesh.position.set(0, 3.80, 0);
    this.treeBodyHitMesh.layers.set(1);
    this.treeBodyHitMesh.visible = false;
    this.treeBodyHitMesh.userData = { interactive: 'treeBody' };
    this.group.add(this.treeBodyHitMesh);

    // 3. Delicate miniature translucent ice-crystal ornaments (1 instanced draw call, ZERO transmission RT!)
    this.ornamentMat = new THREE.ShaderMaterial({
      vertexShader: ornamentCrystalVertexShader,
      fragmentShader: ornamentCrystalFragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: palette.ornament.clone() },
        uCoreColor: { value: palette.treeCore.clone() },
        uTime: { value: 0 },
        uBeatLow: { value: 0 },
      },
    });

    const crystalGeo = new THREE.OctahedronGeometry(0.068, 0);
    const opacityArr = new Float32Array(ornamentCount);
    const sparkArr = new Float32Array(ornamentCount);
    const phaseArr = new Float32Array(ornamentCount);
    for (let i = 0; i < ornamentCount; i++) {
      phaseArr[i] = i * 0.87;
    }
    this.ornamentOpacityAttr = new THREE.InstancedBufferAttribute(opacityArr, 1);
    this.ornamentSparkAttr = new THREE.InstancedBufferAttribute(sparkArr, 1);
    crystalGeo.setAttribute('aOpacity', this.ornamentOpacityAttr);
    crystalGeo.setAttribute('aSpark', this.ornamentSparkAttr);
    crystalGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phaseArr, 1));

    this.ornamentInstancedMesh = new THREE.InstancedMesh(crystalGeo, this.ornamentMat, ornamentCount);
    this.ornamentInstancedMesh.frustumCulled = false;
    this.ornamentInstancedMesh.visible = false;
    this.ornamentInstancedMesh.renderOrder = 5;
    this.group.add(this.ornamentInstancedMesh);

    const hitGeo = new THREE.SphereGeometry(0.30, 8, 8);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const goldenAngle = 2.3999632;
    this.group.add(this.ornamentHitGroup);

    for (let i = 0; i < ornamentCount; i++) {
      const t = (i + 0.5) / ornamentCount;
      const y = 1.05 + t * 5.35;
      const coneR = this.getTreeRadiusAtHeight(y, shape) * 0.88;
      const ang = i * goldenAngle + 0.55;
      const basePos = new THREE.Vector3(Math.cos(ang) * coneR, y, Math.sin(ang) * coneR);

      const nebR = 6.2 + (i % 3) * 1.4;
      const nebPos = new THREE.Vector3(Math.cos(ang) * nebR, 1.6 + (i % 5) * 0.8, Math.sin(ang) * nebR);

      this.tmpDummy.position.copy(basePos);
      this.tmpDummy.rotation.set(0, 0, 0);
      this.tmpDummy.scale.set(0.88, 1.32, 0.88);
      this.tmpDummy.updateMatrix();
      this.ornamentInstancedMesh.setMatrixAt(i, this.tmpDummy.matrix);

      const hMesh = new THREE.Mesh(hitGeo, hitMat);
      hMesh.position.copy(basePos);
      // Layer 1: raycast-only invisible hit target (never rendered into main pass or ice lake reflection)
      hMesh.layers.set(1);
      hMesh.userData = { interactive: 'ornament', ornamentIndex: i };
      this.ornamentHitGroup.add(hMesh);
      this.interactiveMeshes.push(hMesh);

      this.ornaments.push({
        index: i,
        hitMesh: hMesh,
        basePos,
        nebulaPos: nebPos,
        currentPos: basePos.clone(),
        phase: i * 0.87,
        sparkBoost: 0,
      });
    }
    this.ornamentInstancedMesh.instanceMatrix.needsUpdate = true;

    // 4. Local micro-firework pool for ornament clicks
    for (let i = 0; i < 5; i++) {
      const count = 84;
      const positions = new Float32Array(count * 3);
      const velocities = new Float32Array(count * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: palette.ornament.clone(),
        size: 0.068,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pts = new THREE.Points(geo, mat);
      pts.visible = false;
      this.group.add(pts);
      this.fireworks.push({
        points: pts,
        velocities,
        basePositions: positions,
        material: mat,
        age: 0,
        lifetime: 1.05,
        active: false,
      });
    }
  }

  private getTreeRadiusAtHeight(y: number, shape: TreeShapeType): number {
    const hNorm = Math.min(1, Math.max(0, (y - 0.25) / 7.0));
    const baseMax = shape === 'crystal_pine' ? 2.86 : shape === 'double_helix' ? 2.74 : 2.94;
    // Crisp pointed spire at top -> lush fuller organic alpine spruce skirt at bottom
    const taper = Math.pow(1 - hNorm, shape === 'crystal_pine' ? 1.06 : 0.92);
    const tierFreq = shape === 'crystal_pine' ? 10.0 : 13.0;
    const tierWave = 1.0 + 0.13 * Math.sin(hNorm * Math.PI * tierFreq) * (1 - hNorm * 0.48);
    return Math.max(0.05, baseMax * taper * tierWave);
  }

  private buildMicronTreeGeometry(count: number, shape: TreeShapeType): THREE.BufferGeometry {
    const positions = new Float32Array(count * 3);
    const treePos = new Float32Array(count * 3);
    const nebulaPos = new Float32Array(count * 3);
    const meta = new Float32Array(count * 4);

    // 26% velvety inner frost cloud + 74% ultra-dense micron diamond bough mist (fuller mid-lower heart!)
    const coreCount = Math.floor(count * 0.26);

    for (let i = 0; i < count; i++) {
      let layer = 1;
      let tx = 0;
      let ty = 0;
      let tz = 0;
      let size = 1.0;
      let colorMix = Math.random();

      if (i < coreCount) {
        layer = 0;
        const u = Math.pow(Math.random(), 0.92);
        ty = 0.32 + u * 6.84;
        const maxR = this.getTreeRadiusAtHeight(ty, shape) * 0.66;
        const r = Math.pow(Math.random(), 0.68) * maxR;
        const ang = Math.random() * Math.PI * 2;
        tx = Math.cos(ang) * r;
        tz = Math.sin(ang) * r;
        size = 1.75 + Math.random() * 2.05;
      } else {
        layer = 1;
        // Surface-area weighted distribution biasing lush broad lower-mid spruce tiers while keeping apex sharp
        const u = 1.0 - Math.pow(Math.random(), 0.54);
        ty = 0.24 + u * 6.98;
        const tierR = this.getTreeRadiusAtHeight(ty, shape);
        const ang = Math.random() * Math.PI * 2;
        const lobes = shape === 'crystal_pine' ? 6.0 : 8.0;
        const scallop = 0.90 + 0.13 * Math.sin(ang * lobes + Math.floor(u * 13) * 0.72);

        if (shape === 'double_helix') {
          const band = (i % 2) * Math.PI;
          const spiralAng = u * Math.PI * 9.0 + band;
          const jitterA = (Math.random() - 0.5) * 0.85;
          const rHelix = tierR * (0.45 + 0.55 * Math.random());
          tx = Math.cos(spiralAng + jitterA) * rHelix;
          tz = Math.sin(spiralAng + jitterA) * rHelix;
        } else {
          // Layered frost-cloud volume: lush dense mid-lower boughs hugging cleanly up to the 2.92 ribbon contour
          const radialFrac =
            Math.random() < 0.66
              ? 0.36 + Math.pow(Math.random(), 0.62) * 0.63
              : Math.pow(Math.random(), 0.48) * 0.99 + (Math.random() - 0.3) * 0.10;
          const r = Math.max(0.02, tierR * scallop * radialFrac);
          const droop = radialFrac > 0.70 ? -(radialFrac - 0.70) * 0.36 * (1 - u * 0.65) : 0;
          tx = Math.cos(ang) * r;
          tz = Math.sin(ang) * r;
          ty = Math.max(0.18, ty + droop);
        }

        const isGlint = Math.random() > 0.91;
        size = isGlint ? 1.55 + Math.random() * 1.15 : 0.55 + Math.random() * 0.72;
        colorMix = isGlint ? 0.86 + Math.random() * 0.14 : Math.random() * 0.84;
      }

      const i3 = i * 3;
      const i4 = i * 4;

      positions[i3] = tx;
      positions[i3 + 1] = ty;
      positions[i3 + 2] = tz;

      treePos[i3] = tx;
      treePos[i3 + 1] = ty;
      treePos[i3 + 2] = tz;

      // Expansive 3D Nebula Ring for Polaroid gallery mode
      const nebAngle = Math.random() * Math.PI * 2;
      const nebBand =
        Math.random() < 0.74
          ? 6.2 + (Math.random() - 0.5) * 4.4
          : 2.2 + Math.random() * 10.5;
      const nebY = 3.15 + (Math.random() - 0.5) * 3.5 + Math.sin(nebAngle * 2.0) * 0.72;
      nebulaPos[i3] = Math.cos(nebAngle) * nebBand;
      nebulaPos[i3 + 1] = Math.max(0.35, nebY);
      nebulaPos[i3 + 2] = Math.sin(nebAngle) * nebBand;

      meta[i4] = layer;
      meta[i4 + 1] = size;
      meta[i4 + 2] = Math.random() * Math.PI * 2;
      meta[i4 + 3] = colorMix;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aTreePos', new THREE.BufferAttribute(treePos, 3));
    geometry.setAttribute('aNebulaPos', new THREE.BufferAttribute(nebulaPos, 3));
    geometry.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
    return geometry;
  }

  public setPixelRatio(pr: number): void {
    this.particleMaterial.uniforms.uPixelRatio.value = pr;
    this.ribbon.setPixelRatio(pr);
  }

  public setNebulaMode(enabled: boolean): void {
    this.nebulaTarget = enabled ? 1.0 : 0.0;
  }

  public setRevealState(params: {
    treeActive: number;
    waterfallY: number;
    waterfallActive: number;
    ribbonDrawProgress: number;
  }): void {
    this.treeActive = params.treeActive;
    this.waterfallY = params.waterfallY;
    this.waterfallActive = params.waterfallActive;
    this.ribbonDrawProgress = params.ribbonDrawProgress;
  }

  public setPointerWake(worldPos: THREE.Vector3 | null, dt: number): void {
    if (worldPos) {
      this.prevPointerPos.copy(this.pointerPos);
      if (this.pointerActive < 0.05) {
        this.pointerPos.copy(worldPos);
        this.pointerVel.set(0, 0, 0);
      } else {
        this.pointerPos.lerp(worldPos, Math.min(1, dt * 18));
        this.pointerVel.copy(this.pointerPos).sub(this.prevPointerPos).multiplyScalar(1 / Math.max(dt, 0.008));
        this.pointerVel.clampLength(0, 4.0);
      }
      this.pointerTargetActive = 1.0;
    } else {
      this.pointerTargetActive = 0.0;
      this.pointerVel.multiplyScalar(0.85);
    }
  }

  public pulsePointerAt(worldPos: THREE.Vector3): void {
    this.pointerPos.copy(worldPos);
    this.pointerVel.set(0, 0.85, 0);
    this.pointerActive = 1.0;
    this.pointerTargetActive = 0.0;
  }

  public triggerOrnamentFirework(ornamentIndex: number, accentColor: THREE.Color): THREE.Vector3 | null {
    const rec = this.ornaments[ornamentIndex];
    if (!rec) return null;
    rec.sparkBoost = 1.0;

    const origin = rec.currentPos.clone();
    const slot = this.fireworks.find((f) => !f.active) || this.fireworks[0];
    slot.active = true;
    slot.age = 0;
    slot.lifetime = 1.05;
    slot.material.color.copy(accentColor).lerp(new THREE.Color('#ffffff'), 0.5);
    slot.material.opacity = 1;

    const count = slot.basePositions.length / 3;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      slot.basePositions[i3] = origin.x;
      slot.basePositions[i3 + 1] = origin.y;
      slot.basePositions[i3 + 2] = origin.z;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 1.1 + Math.random() * 2.0;
      slot.velocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
      slot.velocities[i3 + 1] = Math.cos(phi) * speed + 0.6;
      slot.velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
    }
    (slot.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    slot.points.visible = true;
    return origin;
  }

  public update(
    dt: number,
    elapsed: number,
    palette: PaletteColors,
    beatLow: number,
    beatHigh: number
  ): void {
    this.nebulaMix += (this.nebulaTarget - this.nebulaMix) * Math.min(1, dt * 2.6);

    const ptrRate = this.pointerTargetActive > this.pointerActive ? 14.0 : 3.2;
    this.pointerActive += (this.pointerTargetActive - this.pointerActive) * Math.min(1, dt * ptrRate);

    const u = this.particleMaterial.uniforms;
    u.uTime.value = elapsed;
    u.uTreeActive.value = this.treeActive;
    u.uWaterfallY.value = this.waterfallY;
    u.uWaterfallActive.value = this.waterfallActive;
    u.uNebulaMix.value = this.nebulaMix;
    u.uBeatLow.value = beatLow;
    u.uBeatHigh.value = beatHigh;
    u.uPointerActive.value = this.pointerActive;

    u.uColorCore.value.copy(palette.treeCore);
    u.uColorPrimary.value.copy(palette.treePrimary);
    u.uColorSecondary.value.copy(palette.treeSecondary);

    // Update single 5.5-turn silk ribbon (fades cleanly away in Nebula gallery mode)
    const ribbonOpacity = Math.max(0, 1.0 - this.nebulaMix * 1.45);
    this.ribbon.setState({
      drawProgress: this.ribbonDrawProgress,
      waterfallY: this.waterfallY,
      waterfallActive: this.waterfallActive,
      opacity: ribbonOpacity,
    });
    this.ribbon.update(elapsed, palette, beatLow);

    // Keep treeBodyHitMesh active strictly in settled tree mode
    this.treeBodyHitMesh.visible = this.treeActive > 0.5 && this.nebulaMix < 0.25;

    // Ornaments illuminate smoothly as waterfall sweeps past each ornament's height (1 instanced draw call)
    const ornamentNebulaFade = Math.max(0, 1.0 - this.nebulaMix * 1.4);
    const anyOrnamentVisible = this.treeActive > 0.5 && ornamentNebulaFade > 0.015;
    this.ornamentInstancedMesh.visible = anyOrnamentVisible;
    this.ornamentHitGroup.visible = anyOrnamentVisible;

    if (anyOrnamentVisible) {
      this.ornamentMat.uniforms.uColor.value.copy(palette.ornament);
      this.ornamentMat.uniforms.uCoreColor.value.copy(palette.treeCore);
      this.ornamentMat.uniforms.uTime.value = elapsed;
      this.ornamentMat.uniforms.uBeatLow.value = beatLow;

      const opArr = this.ornamentOpacityAttr.array as Float32Array;
      const spArr = this.ornamentSparkAttr.array as Float32Array;

      for (const o of this.ornaments) {
        const revealed = o.basePos.y >= this.waterfallY - 0.15 ? 1.0 : 0.0;
        const op = revealed * ornamentNebulaFade * 0.90;
        opArr[o.index] = op;

        o.sparkBoost = Math.max(0, o.sparkBoost - dt * 2.2);
        spArr[o.index] = o.sparkBoost;

        o.currentPos.lerpVectors(o.basePos, o.nebulaPos, this.nebulaMix);
        o.currentPos.y += Math.sin(elapsed * 1.6 + o.phase) * 0.025;
        o.hitMesh.position.copy(o.currentPos);
        o.hitMesh.visible = op > 0.02;

        const sc = op > 0.01 ? 1.0 + beatLow * 0.12 + o.sparkBoost * 0.65 : 0.0001;
        this.tmpDummy.position.copy(o.currentPos);
        this.tmpDummy.rotation.set(
          Math.sin(elapsed * 0.9 + o.phase) * 0.25,
          elapsed * 0.8 + o.phase,
          0
        );
        this.tmpDummy.scale.set(0.88 * sc, 1.32 * sc, 0.88 * sc);
        this.tmpDummy.updateMatrix();
        this.ornamentInstancedMesh.setMatrixAt(o.index, this.tmpDummy.matrix);
      }

      this.ornamentInstancedMesh.instanceMatrix.needsUpdate = true;
      this.ornamentOpacityAttr.needsUpdate = true;
      this.ornamentSparkAttr.needsUpdate = true;
    }

    // Update local firework bursts
    for (const f of this.fireworks) {
      if (!f.active) continue;
      f.age += dt;
      if (f.age >= f.lifetime) {
        f.active = false;
        f.points.visible = false;
        continue;
      }
      const posAttr = f.points.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const drag = Math.pow(0.24, dt);
      for (let i = 0; i < arr.length; i += 3) {
        f.velocities[i] *= drag;
        f.velocities[i + 1] = f.velocities[i + 1] * drag - 1.9 * dt;
        f.velocities[i + 2] *= drag;
        arr[i] += f.velocities[i] * dt;
        arr[i + 1] += f.velocities[i + 1] * dt;
        arr[i + 2] += f.velocities[i + 2] * dt;
      }
      posAttr.needsUpdate = true;
      f.material.opacity = Math.pow(1 - f.age / f.lifetime, 1.4);
    }
  }

  /**
   * Temporarily makes all sub-meshes visible with tiny invisible scale/opacity for GPU pre-warm.
   * Returns a restore function to reset exact standby state.
   */
  public prepareWarmup(): () => void {
    const prevTreeActive = this.particleMaterial.uniforms.uTreeActive.value;
    const prevWfY = this.particleMaterial.uniforms.uWaterfallY.value;
    const prevPtsScale = this.particlePoints.scale.clone();

    const prevOrnVis = this.ornamentInstancedMesh.visible;
    const prevOrnScale = this.ornamentInstancedMesh.scale.clone();
    const prevOpArr = new Float32Array(this.ornamentOpacityAttr.array as Float32Array);

    const prevRibbonVis = this.ribbon.group.visible;
    const prevRibbonScale = this.ribbon.group.scale.clone();

    const prevFwStates = this.fireworks.map((f) => ({
      vis: f.points.visible,
      op: f.material.opacity,
      scale: f.points.scale.clone(),
    }));

    this.particleMaterial.uniforms.uTreeActive.value = 1.0;
    this.particleMaterial.uniforms.uWaterfallY.value = -1.0;
    this.particlePoints.visible = true;
    this.particlePoints.scale.setScalar(0.02);

    this.ornamentInstancedMesh.visible = true;
    this.ornamentInstancedMesh.scale.setScalar(0.02);
    (this.ornamentOpacityAttr.array as Float32Array).fill(0.01);
    this.ornamentOpacityAttr.needsUpdate = true;

    this.ribbon.setState({ drawProgress: 0.5, waterfallY: 4.0, waterfallActive: 0.5, opacity: 0.01 });
    this.ribbon.group.visible = true;
    this.ribbon.group.scale.setScalar(0.02);

    for (const f of this.fireworks) {
      f.points.visible = true;
      f.material.opacity = 0.01;
      f.points.scale.setScalar(0.02);
    }

    return () => {
      this.particleMaterial.uniforms.uTreeActive.value = prevTreeActive;
      this.particleMaterial.uniforms.uWaterfallY.value = prevWfY;
      this.particlePoints.scale.copy(prevPtsScale);

      this.ornamentInstancedMesh.visible = prevOrnVis;
      this.ornamentInstancedMesh.scale.copy(prevOrnScale);
      (this.ornamentOpacityAttr.array as Float32Array).set(prevOpArr);
      this.ornamentOpacityAttr.needsUpdate = true;

      this.ribbon.setState({
        drawProgress: this.ribbonDrawProgress,
        waterfallY: this.waterfallY,
        waterfallActive: this.waterfallActive,
        opacity: 1,
      });
      this.ribbon.group.visible = prevRibbonVis;
      this.ribbon.group.scale.copy(prevRibbonScale);

      this.fireworks.forEach((f, i) => {
        f.points.visible = prevFwStates[i].vis;
        f.material.opacity = prevFwStates[i].op;
        f.points.scale.copy(prevFwStates[i].scale);
      });
    };
  }

  public dispose(): void {
    this.particlePoints.geometry.dispose();
    this.particleMaterial.dispose();
    this.ribbon.dispose();
    this.treeBodyHitMesh.geometry.dispose();
    (this.treeBodyHitMesh.material as THREE.Material).dispose();
    this.ornamentInstancedMesh.geometry.dispose();
    this.ornamentMat.dispose();
    for (const o of this.ornaments) {
      o.hitMesh.geometry.dispose();
      (o.hitMesh.material as THREE.Material).dispose();
    }
    for (const f of this.fireworks) {
      f.points.geometry.dispose();
      f.material.dispose();
    }
  }
}
