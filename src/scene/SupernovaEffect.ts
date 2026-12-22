import * as THREE from 'three';
import type { PaletteColors } from '../utils/color';

const shockwaveVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Layer 1a: Sleek Translucent Accretion Core Glint + Needle-Sharp Radial Starburst Shafts +
 * Airy Particle-Shattered Broadband Energy Ripple (zero over-exposed white/purple blob!).
 */
const accretionShockwaveFragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform vec3 uColorPrimary;
uniform vec3 uColorCore;
uniform float uPostSec;
uniform float uOpacity;
uniform float uVariant; // 0.0 = primary starburst & shockwave, 1.0 = secondary oblique energy wave

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (uOpacity <= 0.003) discard;
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;

  vec2 dir2 = r > 0.0001 ? p / r : vec2(1.0, 0.0);
  float edgeFade = smoothstep(1.0, 0.62, r);

  float dur = uVariant < 0.5 ? 0.88 : 0.98;
  float prog = clamp(uPostSec / dur, 0.0, 1.0);
  float expand = pow(prog, 0.58);

  // Seamless periodic polar noise via unit circle vector
  float nA = noise2(dir2 * 5.0 + vec2(uPostSec * 1.4, uVariant * 5.2));
  float nB = noise2(dir2 * 13.0 - vec2(uPostSec * 2.2, r * 4.2));
  float nShatter = noise2(dir2 * 28.0 + vec2(r * 16.0 - uPostSec * 7.0, uVariant * 3.1));

  // Airy, fragmented broadband energy ripple (translucent cosmic plasma, never a solid pancake)
  float waveR = mix(0.04, 0.88, expand) + (nA - 0.5) * 0.065 * expand;
  float distToWave = r - waveR;
  float bandWidth = mix(0.026, 0.078, prog);
  float mainBand = exp(-pow(distToWave / bandWidth, 2.0));
  float ghostBand = exp(-pow((distToWave + 0.095 * expand) / (bandWidth * 1.35), 2.0)) * 0.36;

  float shatter = mix(0.32, 1.28, smoothstep(0.32, 0.86, nB * 0.58 + nShatter * 0.42));
  float waveFade = smoothstep(0.0, 0.035, prog) * pow(1.0 - prog, 1.65);
  float shockEnergy = (mainBand * 0.62 + ghostBand * 0.48) * shatter * waveFade;

  // Compact incandescent core + razor-fine needle starburst shafts (primary plane only)
  float coreAndRays = 0.0;
  if (uVariant < 0.5) {
    float coreEnv = smoothstep(0.0, 0.02, uPostSec) * exp(-uPostSec * 7.8);
    float coreDisc = exp(-r * r * mix(90.0, 38.0, clamp(uPostSec * 4.0, 0.0, 1.0))) * coreEnv * 1.15;

    float rayEnv = smoothstep(0.0, 0.025, uPostSec) * exp(-uPostSec * 4.6);
    float rayReach = mix(0.10, 0.92, pow(clamp(uPostSec / 0.42, 0.0, 1.0), 0.55));
    float rayFalloff = smoothstep(rayReach, 0.01, r) * exp(-r * 2.6);

    float ang = atan(dir2.y, dir2.x);
    float needle6 = pow(0.5 + 0.5 * cos(ang * 6.0 + 0.35), 28.0);
    float needle12 = pow(0.5 + 0.5 * cos(ang * 12.0 - 0.42), 36.0) * 0.55;
    float fineDustRays = pow(noise2(dir2 * 22.0 + vec2(uPostSec * 2.0, 1.7)), 4.5) * 0.55;
    float rays = (needle6 + needle12 + fineDustRays) * rayFalloff * rayEnv * 0.78;

    coreAndRays = coreDisc + rays;
  }

  float totalEnergy = (shockEnergy * (uVariant < 0.5 ? 0.58 : 0.34) + coreAndRays) * edgeFade * uOpacity;
  if (totalEnergy <= 0.004) discard;

  vec3 col = mix(uColorPrimary, uColorCore, clamp(mainBand * 0.55 + coreAndRays * 0.65, 0.0, 1.0));
  col = mix(col, vec3(0.98, 0.995, 1.0), clamp(coreAndRays * 0.55, 0.0, 0.72));

  // Strictly balanced HDR radiance so MipmapBloom creates silky shimmer with zero pastel clipping
  gl_FragColor = vec4(col * 0.96, clamp(totalEnergy, 0.0, 0.68));
}
`;

/**
 * Pure GPU 24,000 / 9,000-Particle Three-Layer Supernova Explosion Vertex Shader:
 *   Layer 0 (~18%): High-speed radial starburst jet rays + shattered equatorial accretion shards
 *   Layer 1 (~64%): Giant arching hemispherical 3D Curl-Noise stardust waterfall fountain covering >75% screen width
 *   Layer 2 (~18%): Post-ice-impact fullscreen 3D depth-of-field slow snow-mist seamlessly handing off to AmbientSnow
 * Zero CPU per-particle updates!
 */
const supernovaParticlesVertexShader = /* glsl */ `
attribute vec4 aSeed;  // x: azimuth [0..2pi], y: radial spread [0..1], z: trailLag [0..1], w: layer (0=rays, 1=curl waterfall, 2=mist diffusion)
attribute vec4 aExtra; // x: sizeRand, y: colorRand, z: curlSeed, w: depthRand

uniform float uPostSec;    // Seconds since exact beat drop (0 .. 2.65)
uniform float uPixelRatio;
uniform float uOpacity;
uniform vec3 uColorCore;
uniform vec3 uColorPrimary;
uniform vec3 uColorShock;

varying vec3 vColor;
varying float vAlpha;
varying float vSpark;
varying float vSoftness;

float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

vec3 curlTurbulence(vec3 p) {
  const float e = 0.20;
  float n1 = noise3(p + vec3(0.0, e, 0.0)) - noise3(p - vec3(0.0, e, 0.0));
  float n2 = noise3(p + vec3(0.0, 0.0, e)) - noise3(p - vec3(0.0, 0.0, e));
  float n3 = noise3(p + vec3(e, 0.0, 0.0)) - noise3(p - vec3(e, 0.0, 0.0));

  vec3 q = p * 1.15 + vec3(13.7, 29.1, 7.3);
  float m1 = noise3(q + vec3(0.0, e, 0.0)) - noise3(q - vec3(0.0, e, 0.0));
  float m2 = noise3(q + vec3(0.0, 0.0, e)) - noise3(q - vec3(0.0, 0.0, e));
  float m3 = noise3(q + vec3(e, 0.0, 0.0)) - noise3(q - vec3(e, 0.0, 0.0));

  return vec3(n1 - m2, n2 - m3, n3 - m1);
}

void main() {
  float az = aSeed.x;
  float spread = aSeed.y;
  float lag = aSeed.z;
  float layer = aSeed.w;

  float sizeRand = aExtra.x;
  float colorRand = aExtra.y;
  float curlSeed = aExtra.z;
  float depthRand = aExtra.w;

  vec3 apex = vec3(0.0, 7.36, 0.0);
  vec3 pos = apex;
  float alpha = 0.0;
  float ptSize = 1.0;
  vec3 col = uColorCore;
  vSpark = 0.0;
  vSoftness = 0.0;

  if (layer < 0.5) {
    // ==================== LAYER 0: ACCRETION BURST + HIGH-SPEED RADIAL STARBURST RAYS ====================
    float tNorm = clamp(uPostSec / 0.85, 0.0, 1.0);
    float burstCurve = pow(tNorm, 0.46);

    bool isRay = depthRand > 0.42;
    if (isRay) {
      // 20 crisp stellar starburst rays exploding spherically from the tree crown
      float rayIdx = floor(curlSeed * 20.0);
      float rayAz = rayIdx * (6.2831853 / 20.0) + (spread - 0.5) * 0.11;
      float rayPitch = (fract(rayIdx * 0.618034) - 0.36) * 1.32 + (depthRand - 0.72) * 0.28;
      vec3 rayDir = normalize(vec3(cos(rayAz) * cos(rayPitch), sin(rayPitch), sin(rayAz) * cos(rayPitch)));

      float speed = mix(1.6, 10.2, 1.0 - lag * 0.86);
      float travel = speed * burstCurve;
      pos = apex + rayDir * travel;
      pos.y = max(0.08, pos.y - tNorm * tNorm * 1.25);

      float headGlow = 1.0 - smoothstep(0.0, 0.28, lag);
      float fade = smoothstep(0.0, 0.025, uPostSec) * pow(1.0 - tNorm, 1.55);
      alpha = fade * mix(0.36, 0.92, headGlow);
      ptSize = (1.15 + sizeRand * 1.55 + headGlow * 1.45);
      col = mix(uColorPrimary, uColorCore, 0.35 + headGlow * 0.65) * (1.05 + headGlow * 0.55);
      vSpark = headGlow;
    } else {
      // Shattered tilted accretion disk particle belt expanding dynamically around crown
      float rDisk = mix(0.22, 8.2, burstCurve) * (0.64 + 0.56 * spread);
      float swirlAng = az + burstCurve * (1.45 + (1.0 - spread) * 0.65);
      vec3 diskLocal = vec3(cos(swirlAng) * rDisk, (lag - 0.5) * 0.48 * (1.0 + burstCurve * 1.4), sin(swirlAng) * rDisk);
      float tilt = 0.38;
      float ct = cos(tilt), st = sin(tilt);
      vec3 tilted = vec3(
        diskLocal.x,
        diskLocal.y * ct - diskLocal.z * st,
        diskLocal.y * st + diskLocal.z * ct
      );
      vec3 curlOff = curlTurbulence(tilted * 0.36 + vec3(0.0, uPostSec * 1.5, curlSeed * 4.0)) * 0.72 * burstCurve;
      pos = apex + tilted + curlOff;
      pos.y = max(0.08, pos.y - tNorm * tNorm * 0.95);

      float crest = exp(-pow((spread - 0.80) / 0.22, 2.0));
      float fade = smoothstep(0.0, 0.03, uPostSec) * pow(1.0 - tNorm, 1.42);
      alpha = fade * (0.42 + crest * 0.48);
      ptSize = 1.05 + sizeRand * 1.45 + crest * 1.1;
      col = mix(uColorShock, uColorCore, 0.38 + crest * 0.55) * (1.02 + crest * 0.48);
      vSpark = crest * 0.75;
    }
  } else if (layer < 1.5) {
    // ==================== LAYER 1: GIANT ARCHING HEMISPHERICAL 3D CURL-NOISE FOUNTAIN WATERFALL ====================
    // Sweeps continuously from crown (7.36) -> black ice (0.06) in ~0.70s, filling >75% of screen width
    // with braided celestial stardust streams + blazing shockwave leading wavefront!
    float wfTime = uPostSec / 0.70;
    // Cluster azimuth gently into 18 undulating waterfall streams so curl-noise forms visible cosmic ribbons
    float streamBias = sin(az * 9.0 + curlSeed * 6.2831) * 0.08;
    float angWave = sin(az * 4.0) * 0.038 + cos(az * 7.0 + curlSeed * 3.0) * 0.022;

    // Smooth continuous distribution from leading dome crest (lag=0) all the way up to the crown (lag=1)
    float trailLag = lag * 0.78;
    float p = wfTime - trailLag + angWave;
    float p01 = clamp(p, 0.0, 1.0);

    // Fountain arc trajectory: erupts slightly upward & wide out from apex, then pours gracefully downward!
    float fountainLift = sin(pow(p01, 0.48) * 3.14159265) * (0.65 + spread * 1.15) * (1.0 - p01 * 0.72);
    float y = mix(7.36, 0.06, pow(p01, 1.22)) + fountainLift;

    // Huge sweeping hemispherical canopy breaking far beyond the narrow tree cone (radius up to 8.4 units!)
    float canopyWidth = mix(2.75, 8.35, pow(spread, 0.68));
    float umbrellaCurve = pow(p01, 0.56);
    float baseR = mix(0.10, canopyWidth, umbrellaCurve);

    // Spiral drape + lush 3D Curl-Noise turbulent swirling tendrils
    float swirlAz = az + streamBias + pow(p01, 1.1) * mix(1.35, 0.55, spread);
    vec3 basePos = vec3(cos(swirlAz) * baseR, y, sin(swirlAz) * baseR);
    vec3 curlField = curlTurbulence(basePos * 0.34 + vec3(curlSeed * 2.7, -uPostSec * 1.85, curlSeed * 1.9));
    float curlAmp = (0.38 + 1.25 * sin(p01 * 3.14159265)) * (0.42 + 0.68 * spread);
    pos = basePos + curlField * curlAmp;

    // Post-ice-impact lateral fan-out wave & gentle rebound mist after p > 0.90
    float postIce = smoothstep(0.90, 1.85, p);
    vec2 radialDir = normalize(pos.xz + vec2(0.0001));
    pos.xz += radialDir * postIce * (2.4 + spread * 4.6);
    pos.y = max(0.06, pos.y + postIce * (0.55 + depthRand * 2.1));

    // Leading shockwave wavefront brightness & size gradient + lush visible celestial waterfall curtain
    float isCrest = 1.0 - smoothstep(0.0, 0.20, trailLag);
    float crestBand = exp(-pow(trailLag / 0.11, 2.0));

    float birth = smoothstep(0.0, 0.035, p + 0.015);
    float fadeTail = 1.0 - smoothstep(0.95, 2.05, p);
    float veilWeight = mix(1.0, 0.72, lag);

    alpha = birth * fadeTail * veilWeight * (0.72 + isCrest * 0.28) * 0.94;
    ptSize = (1.35 + sizeRand * 2.05) * (1.0 + isCrest * 1.05 + postIce * 0.45);

    // Rich sapphire-cyan -> ice-white jewel color separation with blazing luminous wavefront!
    vec3 outerSapphire = mix(uColorPrimary, uColorShock, colorRand * 0.75);
    vec3 streamCol = mix(outerSapphire, uColorCore, 0.44 + isCrest * 0.50);
    col = mix(streamCol, vec3(0.99, 0.995, 1.0), crestBand * 0.62) * (1.08 + isCrest * 0.72);
    vSpark = isCrest;
    vSoftness = mix(0.18, 0.68, postIce);
  } else {
    // ==================== LAYER 2: FULLSCREEN 3D DEPTH SLOW SNOW-MIST DIFFUSION ====================
    float mistAge = max(0.0, uPostSec - 0.34 - lag * 0.24);
    float mistNorm = clamp(mistAge / 2.20, 0.0, 1.0);

    float expandR = mix(2.2 + spread * 3.8, 5.5 + spread * 11.2, pow(mistNorm, 0.58));
    float driftAz = az + mistAge * (0.13 + (depthRand - 0.5) * 0.11);
    float baseY = mix(0.25 + lag * 2.2, 0.4 + depthRand * 9.2, pow(mistNorm, 0.62)) - mistAge * 0.28;
    vec3 mistBase = vec3(cos(driftAz) * expandR, max(0.08, baseY), sin(driftAz) * expandR);
    vec3 slowCurl = curlTurbulence(mistBase * 0.22 + vec3(0.0, -mistAge * 0.38, curlSeed * 5.0));
    pos = mistBase + slowCurl * (0.45 + mistNorm * 1.25);
    pos.y = max(0.06, pos.y);

    float fadeIn = smoothstep(0.0, 0.18, mistAge);
    float fadeOut = 1.0 - smoothstep(0.42, 1.0, mistNorm);
    alpha = fadeIn * fadeOut * (0.34 + 0.38 * sizeRand);
    ptSize = (1.30 + sizeRand * 2.55) * (1.0 + mistNorm * 0.36);
    col = mix(uColorCore, uColorPrimary, colorRand * 0.58) * 0.98;
    vSpark = 0.0;
    vSoftness = 0.78;
  }

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  float dist = max(1.2, -mvPos.z);

  float nearDof = smoothstep(6.5, 2.2, dist);
  float finalSize = ptSize * uPixelRatio * (14.2 / dist) * (1.0 + nearDof * 0.52);
  gl_PointSize = clamp(finalSize, 1.15, mix(9.5, 15.0, vSoftness + nearDof * 0.4));

  vColor = col;
  vAlpha = clamp(alpha * uOpacity, 0.0, 0.94);
  vSoftness = clamp(vSoftness + nearDof * 0.42, 0.0, 1.0);

  gl_Position = projectionMatrix * mvPos;
}
`;

const supernovaParticlesFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying float vSpark;
varying float vSoftness;

void main() {
  if (vAlpha <= 0.004) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  if (r > 0.5) discard;

  float coreTight = mix(56.0, 14.0, vSoftness);
  float core = exp(-r * r * coreTight);
  float halo = exp(-r * r * mix(16.0, 6.4, vSoftness)) * mix(0.28, 0.54, vSoftness);

  float glint = 0.0;
  if (vSpark > 0.05) {
    float cx = exp(-abs(uv.y) * 36.0) * exp(-abs(uv.x) * 8.5);
    float cy = exp(-abs(uv.x) * 36.0) * exp(-abs(uv.y) * 8.5);
    glint = (cx + cy) * 0.38 * vSpark;
  }

  float alpha = clamp((core + halo + glint) * vAlpha, 0.0, 1.0);
  if (alpha <= 0.004) discard;

  gl_FragColor = vec4(vColor, alpha);
}
`;

/**
 * V3 Cinema 3-Layer Pure-GPU Supernova Assembly (24,000 desktop / 9,000 mobile particles).
 */
export class SupernovaEffect {
  public readonly group = new THREE.Group();
  private readonly shockAMesh: THREE.Mesh;
  private readonly shockBMesh: THREE.Mesh;
  private readonly shockAMat: THREE.ShaderMaterial;
  private readonly shockBMat: THREE.ShaderMaterial;
  private readonly particlePoints: THREE.Points;
  private readonly particleMat: THREE.ShaderMaterial;
  public readonly particleCount: number;

  constructor(palette: PaletteColors, pixelRatio: number, isMobile: boolean) {
    const planeGeoA = new THREE.PlaneGeometry(17.5, 17.5);
    this.shockAMat = new THREE.ShaderMaterial({
      vertexShader: shockwaveVertexShader,
      fragmentShader: accretionShockwaveFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColorPrimary: { value: palette.shockwave.clone() },
        uColorCore: { value: palette.treeCore.clone() },
        uPostSec: { value: 0 },
        uOpacity: { value: 0 },
        uVariant: { value: 0.0 },
      },
    });
    this.shockAMesh = new THREE.Mesh(planeGeoA, this.shockAMat);
    this.shockAMesh.position.set(0, 7.36, 0);
    this.shockAMesh.rotation.set(Math.PI * 0.36, 0.14, 0.18);
    this.shockAMesh.frustumCulled = false;
    this.shockAMesh.visible = false;
    this.shockAMesh.renderOrder = 7;
    this.group.add(this.shockAMesh);

    const planeGeoB = new THREE.PlaneGeometry(16.0, 16.0);
    this.shockBMat = this.shockAMat.clone();
    this.shockBMat.uniforms.uVariant.value = 1.0;
    this.shockBMesh = new THREE.Mesh(planeGeoB, this.shockBMat);
    this.shockBMesh.position.set(0, 7.36, 0);
    this.shockBMesh.rotation.set(Math.PI * 0.58, -0.34, -0.28);
    this.shockBMesh.frustumCulled = false;
    this.shockBMesh.visible = false;
    this.shockBMesh.renderOrder = 7;
    this.group.add(this.shockBMesh);

    const count = isMobile ? 9000 : 24000;
    this.particleCount = count;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    const extras = new Float32Array(count * 4);

    const layer0End = Math.floor(count * 0.18);
    const layer1End = Math.floor(count * 0.82);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      positions[i3] = 0;
      positions[i3 + 1] = 7.36;
      positions[i3 + 2] = 0;

      const layer = i < layer0End ? 0.0 : i < layer1End ? 1.0 : 2.0;

      seeds[i4] = Math.random() * Math.PI * 2;
      seeds[i4 + 1] = Math.random();
      seeds[i4 + 2] = Math.random();
      seeds[i4 + 3] = layer;

      extras[i4] = Math.random();
      extras[i4 + 1] = Math.random();
      extras[i4 + 2] = Math.random();
      extras[i4 + 3] = Math.random();
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    pGeo.setAttribute('aExtra', new THREE.BufferAttribute(extras, 4));

    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: supernovaParticlesVertexShader,
      fragmentShader: supernovaParticlesFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPostSec: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uOpacity: { value: 0 },
        uColorCore: { value: palette.treeCore.clone() },
        uColorPrimary: { value: palette.treePrimary.clone() },
        uColorShock: { value: palette.shockwave.clone() },
      },
    });

    this.particlePoints = new THREE.Points(pGeo, this.particleMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.visible = false;
    this.particlePoints.renderOrder = 6;
    this.group.add(this.particlePoints);
  }

  public setPixelRatio(pr: number): void {
    this.particleMat.uniforms.uPixelRatio.value = pr;
  }

  public setPostDropTime(tPostSec: number, palette: PaletteColors): void {
    if (tPostSec <= 0 || tPostSec > 2.65) {
      this.shockAMesh.visible = false;
      this.shockBMesh.visible = false;
      this.particlePoints.visible = false;
      return;
    }

    const showA = tPostSec < 0.96;
    this.shockAMesh.visible = showA;
    if (showA) {
      this.shockAMat.uniforms.uPostSec.value = tPostSec;
      this.shockAMat.uniforms.uOpacity.value = 1.0;
      this.shockAMat.uniforms.uColorPrimary.value.copy(palette.shockwave);
      this.shockAMat.uniforms.uColorCore.value.copy(palette.treeCore);
    }

    const tB = tPostSec - 0.04;
    const showB = tB > 0 && tB < 1.05;
    this.shockBMesh.visible = showB;
    if (showB) {
      this.shockBMat.uniforms.uPostSec.value = tB;
      this.shockBMat.uniforms.uOpacity.value = 0.85;
      this.shockBMat.uniforms.uColorPrimary.value.copy(palette.treePrimary);
      this.shockBMat.uniforms.uColorCore.value.copy(palette.treeCore);
    }

    const masterFade = tPostSec < 2.65 ? Math.min(1.0, tPostSec / 0.03) * (1.0 - Math.max(0, (tPostSec - 2.15) / 0.5)) : 0;
    this.particleMat.uniforms.uPostSec.value = tPostSec;
    this.particleMat.uniforms.uOpacity.value = Math.max(0, masterFade);
    this.particleMat.uniforms.uColorCore.value.copy(palette.treeCore);
    this.particleMat.uniforms.uColorPrimary.value.copy(palette.treePrimary);
    this.particleMat.uniforms.uColorShock.value.copy(palette.shockwave);
    this.particlePoints.visible = masterFade > 0.004;
  }

  public prepareWarmup(): () => void {
    const prevA = { vis: this.shockAMesh.visible, op: this.shockAMat.uniforms.uOpacity.value, sc: this.shockAMesh.scale.clone(), pos: this.shockAMesh.position.clone() };
    const prevB = { vis: this.shockBMesh.visible, op: this.shockBMat.uniforms.uOpacity.value, sc: this.shockBMesh.scale.clone(), pos: this.shockBMesh.position.clone() };
    const prevP = {
      vis: this.particlePoints.visible,
      op: this.particleMat.uniforms.uOpacity.value,
      t: this.particleMat.uniforms.uPostSec.value,
      sc: this.particlePoints.scale.clone(),
    };

    // Place briefly inside center view at tiny invisible opacity so D3D11/ANGLE finalizes pixel PSOs completely
    this.shockAMesh.visible = true;
    this.shockAMesh.position.set(0, 3.4, 0);
    this.shockAMat.uniforms.uPostSec.value = 0.14;
    this.shockAMat.uniforms.uOpacity.value = 0.008;
    this.shockAMesh.scale.setScalar(0.02);

    this.shockBMesh.visible = true;
    this.shockBMesh.position.set(0, 3.4, 0);
    this.shockBMat.uniforms.uPostSec.value = 0.14;
    this.shockBMat.uniforms.uOpacity.value = 0.008;
    this.shockBMesh.scale.setScalar(0.02);

    this.particlePoints.visible = true;
    this.particleMat.uniforms.uPostSec.value = 0.28;
    this.particleMat.uniforms.uOpacity.value = 0.008;
    this.particlePoints.scale.setScalar(0.02);

    return () => {
      this.shockAMesh.visible = prevA.vis;
      this.shockAMesh.position.copy(prevA.pos);
      this.shockAMat.uniforms.uOpacity.value = prevA.op;
      this.shockAMesh.scale.copy(prevA.sc);

      this.shockBMesh.visible = prevB.vis;
      this.shockBMesh.position.copy(prevB.pos);
      this.shockBMat.uniforms.uOpacity.value = prevB.op;
      this.shockBMesh.scale.copy(prevB.sc);

      this.particlePoints.visible = prevP.vis;
      this.particleMat.uniforms.uOpacity.value = prevP.op;
      this.particleMat.uniforms.uPostSec.value = prevP.t;
      this.particlePoints.scale.copy(prevP.sc);
    };
  }

  public dispose(): void {
    this.shockAMesh.geometry.dispose();
    this.shockBMesh.geometry.dispose();
    this.shockAMat.dispose();
    this.shockBMat.dispose();
    this.particlePoints.geometry.dispose();
    this.particleMat.dispose();
  }
}
