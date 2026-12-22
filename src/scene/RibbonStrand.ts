import * as THREE from 'three';
import type { PaletteColors } from '../utils/color';
import type { TreeShapeType } from '../types/config';

const ribbonVertexShader = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Single razor-fine tapered luminous silk ribbon with live weaving tip & waterfall glow
const ribbonFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec3 vWorldPos;

uniform float uTime;
uniform float uDrawProgress; // 0..1 woven live behind climbing snowflake
uniform float uWaterfallY;   // Sweeping top->bottom illumination boost
uniform float uWaterfallActive;
uniform float uOpacity;
uniform float uBeatLow;
uniform vec3 uColorA;
uniform vec3 uColorB;

void main() {
  if (uOpacity <= 0.004) discard;
  // vUv.x: 0 (tree bottom) -> 1 (tree apex snowflake)
  if (vUv.x > uDrawProgress) discard;

  // Luminous silk core + soft wide frosted mist aura blending organically into pine boughs
  float across = abs(vUv.y - 0.5) * 2.0;
  float core = exp(-across * across * 17.0);
  float edgeGlow = exp(-across * across * 4.6) * 0.50;
  float mistAura = exp(-across * across * 1.65) * 0.34;

  // Subtle flowing shimmer traveling along the 5.5 turns
  float travel = 0.78 + 0.22 * sin(vUv.x * 46.0 - uTime * 3.4);
  float pulse = 0.88 + 0.12 * sin(vUv.x * 16.0 - uTime * 1.8) + uBeatLow * 0.24;

  // Bright silver weaving tip trailing right behind the climbing snowflake
  float tipDist = uDrawProgress - vUv.x;
  float weavingTip = (uDrawProgress < 0.995) ? exp(-tipDist * 28.0) * 1.45 : 0.0;

  // Waterfall cascade boost as the stardust waterfall sweeps down across each turn
  float wfHighlight = 0.0;
  if (uWaterfallActive > 0.01) {
    float dy = abs(vWorldPos.y - uWaterfallY);
    wfHighlight = exp(-dy * dy * 2.6) * 1.35 * uWaterfallActive;
  }

  // Smooth fade-in at bottom tail & top convergence
  float endFade = smoothstep(0.0, 0.065, vUv.x) * smoothstep(1.0, 0.985, vUv.x);

  vec3 baseCol = mix(uColorA, uColorB, 0.5 + 0.5 * sin(vUv.x * 12.0 - uTime * 0.9));
  vec3 col = mix(baseCol, vec3(1.0), clamp(core * 0.62 + weavingTip * 0.5 + wfHighlight * 0.4, 0.0, 0.94));

  float alpha = clamp((core + edgeGlow + mistAura) * travel * pulse * endFade * uOpacity * (0.90 + weavingTip + wfHighlight), 0.0, 1.0);
  if (alpha < 0.005) discard;

  gl_FragColor = vec4(col * (1.02 + weavingTip * 0.62 + wfHighlight * 0.52), alpha);
}
`;

const trailVertexShader = /* glsl */ `
attribute vec4 aMeta; // x: curveU (0..1), y: size, z: phase, w: driftRadius

uniform float uTime;
uniform float uPixelRatio;
uniform float uDrawProgress;
uniform float uOpacity;
uniform float uBeatLow;
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec3 vColor;
varying float vAlpha;
varying float vSoftMist;

void main() {
  float u = aMeta.x;
  float size = aMeta.y;
  float phase = aMeta.z;
  float drift = aMeta.w;

  // Reveal strictly BEHIND the ascending snowflake (u <= uDrawProgress)
  float visible = 1.0 - smoothstep(uDrawProgress - 0.012, uDrawProgress + 0.004, u);

  vec3 pos = position;
  pos.x += sin(uTime * 1.4 + phase) * drift;
  pos.y += cos(uTime * 1.2 + phase * 1.3) * drift * 0.8;
  pos.z += cos(uTime * 1.5 + phase * 0.8) * drift;

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  float dist = max(1.4, -mvPos.z);

  float isMist = step(2.1, size);
  vSoftMist = isMist;

  float tw = 0.56 + 0.44 * sin(uTime * 3.1 + phase * 7.0);
  float tipBoost = (uDrawProgress < 0.995) ? exp(-max(0.0, uDrawProgress - u) * 26.0) * 1.4 : 0.0;

  gl_PointSize = clamp(size * uPixelRatio * (12.0 / dist) * (1.0 + tipBoost * 0.5), 1.0, isMist > 0.5 ? 14.5 : 7.8);
  vColor = mix(uColorA, uColorB, fract(phase * 3.1)) * (1.04 + uBeatLow * 0.25 + tipBoost * 0.8);
  vAlpha = visible * uOpacity * tw * (isMist > 0.5 ? 0.24 : 0.72);

  gl_Position = projectionMatrix * mvPos;
}
`;

const trailFragmentShader = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
varying float vSoftMist;

void main() {
  if (vAlpha <= 0.004) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  if (r > 0.5) discard;
  float dotMask = vSoftMist > 0.5
    ? exp(-r * r * 11.0)
    : (exp(-r * r * 52.0) + exp(-r * r * 16.0) * 0.28);
  float alpha = clamp(dotMask * vAlpha, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vColor, alpha);
}
`;

export const SPIRAL_TURNS = 5.5;
export const TREE_BASE_Y = 0.46;
export const TREE_APEX_Y = 7.36;

/**
 * Evaluates the exact 3D point on the 5.5-turn single outer spiral ribbon for u in [0, 1].
 * Matches the fuller V3 tree radius (2.92 at base) so the ribbon hugs the frosted boughs seamlessly.
 */
export function evaluateSpiralPoint(u: number, shape: TreeShapeType, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.max(0, Math.min(1, u));
  const y = TREE_BASE_Y + c * (TREE_APEX_Y - TREE_BASE_Y);
  // Nestled seamlessly along the frosted outer boughs (2.76 vs 2.94 skirt tips -> zero detached wire hoop!)
  const baseMax = shape === 'crystal_pine' ? 2.68 : shape === 'double_helix' ? 2.58 : 2.76;
  const r = baseMax * Math.pow(1 - c, 0.95);
  // Start angle aligns smoothly with Bounce #2 landing spot near right-front (+x, +z)
  const startAngle = 0.24;
  const theta = startAngle + c * Math.PI * 2 * SPIRAL_TURNS;
  out.set(Math.sin(theta) * r, y, Math.cos(theta) * r);
  return out;
}

/**
 * Single ultra-fine tapered luminous silk ribbon spiraling 5.5 turns around the tree
 * + attached micro-stardust edge sparkles. Dyes smoothly across all 3 track skins!
 */
export class RibbonStrand {
  public readonly group = new THREE.Group();
  private readonly ribbonMesh: THREE.Mesh;
  private readonly ribbonMat: THREE.ShaderMaterial;
  private readonly trailPoints: THREE.Points;
  private readonly trailMat: THREE.ShaderMaterial;

  constructor(shape: TreeShapeType, palette: PaletteColors, pixelRatio: number, isMobile: boolean) {
    const ribbonGeo = this.buildCrossedRibbonGeometry(shape, 480);
    this.ribbonMat = new THREE.ShaderMaterial({
      vertexShader: ribbonVertexShader,
      fragmentShader: ribbonFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uDrawProgress: { value: 0 },
        uWaterfallY: { value: 8.0 },
        uWaterfallActive: { value: 0 },
        uOpacity: { value: 1 },
        uBeatLow: { value: 0 },
        uColorA: { value: palette.ribbonA.clone() },
        uColorB: { value: palette.ribbonB.clone() },
      },
    });
    this.ribbonMesh = new THREE.Mesh(ribbonGeo, this.ribbonMat);
    this.ribbonMesh.frustumCulled = false;
    this.ribbonMesh.renderOrder = 4;
    this.group.add(this.ribbonMesh);

    // Attached micro-stardust edge sparkles + soft frosty mist-glow particles hugging the 5.5-turn ribbon
    const trailCount = isMobile ? 1900 : 3800;
    const positions = new Float32Array(trailCount * 3);
    const meta = new Float32Array(trailCount * 4);
    const p = new THREE.Vector3();
    for (let i = 0; i < trailCount; i++) {
      const u = Math.random();
      evaluateSpiralPoint(u, shape, p);
      // 30% soft misty halo dust nested slightly inward/around ribbon to eliminate hard wire feel
      const isMist = i % 10 < 3;
      const spreadScale = isMist ? 0.34 : 0.16;
      const jitterR = (Math.random() - 0.5) * spreadScale * (1.0 - u * 0.55);
      const jitterY = (Math.random() - 0.5) * (isMist ? 0.24 : 0.12) * (1.0 - u * 0.55);
      const a = Math.random() * Math.PI * 2;
      const inwardPull = isMist ? 0.94 : 0.985;
      const i3 = i * 3;
      const i4 = i * 4;
      positions[i3] = p.x * inwardPull + Math.cos(a) * jitterR;
      positions[i3 + 1] = p.y + jitterY;
      positions[i3 + 2] = p.z * inwardPull + Math.sin(a) * jitterR;

      meta[i4] = u;
      meta[i4 + 1] = isMist ? 2.35 + Math.random() * 1.45 : 0.78 + Math.random() * 1.15;
      meta[i4 + 2] = Math.random() * Math.PI * 2;
      meta[i4 + 3] = isMist ? 0.025 + Math.random() * 0.04 : 0.015 + Math.random() * 0.032;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    trailGeo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));

    this.trailMat = new THREE.ShaderMaterial({
      vertexShader: trailVertexShader,
      fragmentShader: trailFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uDrawProgress: { value: 0 },
        uOpacity: { value: 1 },
        uBeatLow: { value: 0 },
        uColorA: { value: palette.ribbonA.clone() },
        uColorB: { value: palette.ribbonB.clone() },
      },
    });
    this.trailPoints = new THREE.Points(trailGeo, this.trailMat);
    this.trailPoints.frustumCulled = false;
    this.trailPoints.renderOrder = 4;
    this.group.add(this.trailPoints);
  }

  /**
   * Constructs two perpendicular intersecting tapered ribbon strips along the 5.5-turn spiral
   * so the strand remains razor-sharp and luminous from all 360° camera angles.
   */
  private buildCrossedRibbonGeometry(shape: TreeShapeType, segments: number): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      pts.push(evaluateSpiralPoint(i / segments, shape));
    }

    const addStrip = (verticalAxis: boolean, vertexOffset: number) => {
      const tangent = new THREE.Vector3();
      const radial = new THREE.Vector3();
      const side = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);

      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        const cur = pts[i];
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(segments, i + 1)];
        tangent.copy(next).sub(prev).normalize();

        radial.set(cur.x, 0, cur.z);
        if (radial.lengthSq() < 1e-5) radial.set(1, 0, 0);
        else radial.normalize();

        if (verticalAxis) {
          side.crossVectors(tangent, radial).normalize();
        } else {
          side.crossVectors(tangent, up).normalize();
        }

        // Graceful taper with velvety mist aura margin: blends smoothly into frosted boughs
        const taper = Math.sin(Math.pow(u, 0.72) * Math.PI * 0.92 + 0.14);
        const halfW = (0.012 + 0.036 * taper) * (1.0 - u * 0.34);

        positions.push(
          cur.x - side.x * halfW,
          cur.y - side.y * halfW,
          cur.z - side.z * halfW,
          cur.x + side.x * halfW,
          cur.y + side.y * halfW,
          cur.z + side.z * halfW
        );
        uvs.push(u, 0, u, 1);

        if (i < segments) {
          const a = vertexOffset + i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          indices.push(a, b, c, b, d, c);
        }
      }
    };

    addStrip(true, 0);
    addStrip(false, (segments + 1) * 2);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  public setPixelRatio(pr: number): void {
    this.trailMat.uniforms.uPixelRatio.value = pr;
  }

  public setState(params: {
    drawProgress: number;
    waterfallY: number;
    waterfallActive: number;
    opacity: number;
  }): void {
    this.ribbonMat.uniforms.uDrawProgress.value = params.drawProgress;
    this.ribbonMat.uniforms.uWaterfallY.value = params.waterfallY;
    this.ribbonMat.uniforms.uWaterfallActive.value = params.waterfallActive;
    this.ribbonMat.uniforms.uOpacity.value = params.opacity;

    this.trailMat.uniforms.uDrawProgress.value = params.drawProgress;
    this.trailMat.uniforms.uOpacity.value = params.opacity;

    const vis = params.drawProgress > 0.002 && params.opacity > 0.004;
    this.group.visible = vis;
  }

  public update(elapsed: number, palette: PaletteColors, beatLow: number): void {
    this.ribbonMat.uniforms.uTime.value = elapsed;
    this.ribbonMat.uniforms.uBeatLow.value = beatLow;
    this.ribbonMat.uniforms.uColorA.value.copy(palette.ribbonA);
    this.ribbonMat.uniforms.uColorB.value.copy(palette.ribbonB);

    this.trailMat.uniforms.uTime.value = elapsed;
    this.trailMat.uniforms.uBeatLow.value = beatLow;
    this.trailMat.uniforms.uColorA.value.copy(palette.ribbonA);
    this.trailMat.uniforms.uColorB.value.copy(palette.ribbonB);
  }

  public dispose(): void {
    this.ribbonMesh.geometry.dispose();
    this.ribbonMat.dispose();
    this.trailPoints.geometry.dispose();
    this.trailMat.dispose();
  }
}
