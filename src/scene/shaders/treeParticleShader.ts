export const treeParticleVertexShader = /* glsl */ `
attribute vec3 aTreePos;
attribute vec3 aNebulaPos;
attribute vec4 aMeta; // x: layer (0 inner frost core, 1 micron diamond boughs), y: size, z: phase, w: colorMix

uniform float uTime;
uniform float uPixelRatio;
uniform float uSizeScale;
uniform float uDensityCompensation;

// V2 Waterfall Brush-On Tree Reveal (sweeps top y=7.5 -> bottom y=-0.3 over 0.65s)
uniform float uTreeActive;      // 0 before beat drop, 1 once beat drops
uniform float uWaterfallY;      // Sweeping wavefront altitude
uniform float uWaterfallActive; // 1 during cascade sweep, fades to 0 once settled
uniform float uNebulaMix;       // 0 = sculpted tree, 1 = 3D Nebula Polaroid Ring

uniform float uBeatLow;
uniform float uBeatHigh;

uniform vec3 uPointerPos;
uniform vec3 uPointerVel;
uniform float uPointerActive;

uniform vec3 uColorCore;
uniform vec3 uColorPrimary;
uniform vec3 uColorSecondary;

varying vec3 vColor;
varying float vAlpha;
varying float vLayer;
varying float vTwinkle;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

void main() {
  float layer = aMeta.x;
  float baseSize = aMeta.y;
  float phase = aMeta.z;
  float colorMix = aMeta.w;

  // 1. Sculpted micron-scale frosted diamond tree position
  vec3 treeP = aTreePos;
  float heightNorm = clamp((treeP.y - 0.2) / 7.1, 0.0, 1.0);

  if (layer < 0.5) {
    // Inner frost-mist spine breathing softly with low-frequency beats
    float coreBreath = 1.0 + sin(uTime * 1.6 + phase) * 0.032 + uBeatLow * 0.075;
    treeP.xz *= coreBreath;
  } else {
    // Gentle alpine winter breeze across outer pine tips
    float wind = sin(uTime * 0.8 + treeP.y * 0.72 + phase) * 0.018 * (0.25 + heightNorm);
    treeP.x += wind;
    treeP.z += cos(uTime * 0.68 + phase) * 0.015 * (0.25 + heightNorm);
    treeP.xz *= 1.0 + uBeatLow * 0.015 * (1.0 - heightNorm * 0.4);
  }

  // 2. Nebula Gallery 3D orbital ring target
  vec3 nebP = aNebulaPos;
  float nebOrb = uTime * (0.04 + 0.02 * colorMix);
  nebP.xz = rot2(nebOrb) * nebP.xz;
  nebP.y += sin(uTime * 0.65 + phase) * 0.14;

  vec3 pos = mix(treeP, nebP, uNebulaMix);

  // 3. Waterfall brush-on reveal (top -> bottom cascade)
  // Particles above uWaterfallY illuminate immediately with a bright cascading wave crest!
  float revealed = uTreeActive * smoothstep(uWaterfallY - 0.35, uWaterfallY + 0.22, aTreePos.y);
  float waveDist = abs(aTreePos.y - uWaterfallY);
  float waveCrest = uWaterfallActive * exp(-waveDist * waveDist * 4.2) * uTreeActive;

  // Brief outward waterfall spray shimmer right at the sweeping wavefront
  if (waveCrest > 0.01 && uNebulaMix < 0.1) {
    vec2 outDir = normalize(pos.xz + vec2(0.0001));
    pos.xz += outDir * waveCrest * (0.18 + colorMix * 0.16);
    pos.y += waveCrest * 0.09;
  }

  // 4. Magnetic Pointer Stardust Wake
  float wakeBoost = 0.0;
  if (uPointerActive > 0.005 && revealed > 0.5) {
    vec3 toPart = pos - uPointerPos;
    float d = length(toPart);
    float radius = 1.6;
    if (d < radius) {
      float influence = pow(1.0 - d / radius, 2.0) * uPointerActive;
      vec3 pushDir = normalize(toPart + vec3(0.0001, 0.001, 0.0));
      vec3 swirl = cross(vec3(0.0, 1.0, 0.0), pushDir);
      pos += pushDir * influence * 0.58 + swirl * influence * 0.28 + uPointerVel * influence * 0.25;
      wakeBoost = influence;
    }
  }

  // Inner-bright / outer-soft frosted diamond shading (matching fuller 2.94 tree silhouette)
  float coneRAtY = max(0.18, 2.94 * pow(1.0 - heightNorm, 0.94));
  float radialNorm = clamp(length(aTreePos.xz) / coneRAtY, 0.0, 1.0);
  float isDiamondGlint = smoothstep(0.84, 0.98, colorMix);

  // Boost mid-lower tree softness & lush frost heart density
  float lowerFullness = mix(1.26, 1.0, smoothstep(0.16, 0.74, heightNorm));

  vec3 col;
  if (layer < 0.5) {
    // Rich velvety inner frost-mist heart (stronger warm/icy glow in mid-lower core)
    col = mix(uColorCore, uColorPrimary, radialNorm * 0.55) * (1.20 - radialNorm * 0.22) * mix(1.12, 1.0, smoothstep(0.2, 0.75, heightNorm));
  } else {
    // Inner glowing frost transitioning to silky misty outer boughs + pinpoint diamond glints
    vec3 innerFrost = mix(uColorCore, uColorPrimary, 0.38);
    vec3 outerMist = mix(uColorPrimary, uColorSecondary, 0.46 + colorMix * 0.36);
    vec3 branchCol = mix(innerFrost, outerMist, smoothstep(0.16, 0.92, radialNorm)) * 1.18;
    col = mix(branchCol, vec3(0.99, 0.995, 1.0) * 1.32, isDiamondGlint * 0.88);
  }

  float tw = 0.72 + 0.28 * sin(uTime * (2.4 + colorMix * 3.8) + phase * 6.2831);
  float spark = pow(max(0.0, sin(uTime * 4.6 + phase * 21.3)), 15.0);
  vTwinkle = tw + spark * (0.9 + uBeatHigh * 0.9);

  float lum = 1.0 + waveCrest * 1.35 + wakeBoost * 0.8 + uBeatLow * (layer < 0.5 ? 0.32 : 0.14);
  vColor = col * lum;
  vLayer = layer;

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  float distToCam = max(1.4, -mvPos.z);

  // Micron-scale fine diamond cloud sizes: fuller velvety mid-lower frost mist + crisp needle glints
  float layerSizeMul = layer < 0.5 ? 1.98 * mix(1.12, 0.95, heightNorm) : mix(0.98, 1.50, isDiamondGlint);
  float size = baseSize * layerSizeMul * uSizeScale * uPixelRatio * (1.0 + spark * 0.42 + wakeBoost * 0.4 + waveCrest * 0.55);
  gl_PointSize = clamp(size * (14.4 / distToCam), 1.25, layer < 0.5 ? 22.0 : 11.8);

  // Rich frosted cloud density (enhanced mid-lower spruce boughs & velvety core)
  float radialSoft = mix(1.24, 0.78, smoothstep(0.44, 1.0, radialNorm));
  float baseAlpha = layer < 0.5
    ? 0.172 * lowerFullness
    : mix(0.58, 0.92, isDiamondGlint) * radialSoft * mix(1.12, 1.0, smoothstep(0.25, 0.75, heightNorm));

  float apexGuard = mix(1.0, 0.62, smoothstep(0.72, 0.99, heightNorm) * (1.0 - uNebulaMix));
  float nebBoost = mix(1.0, 1.18, uNebulaMix);

  vAlpha = clamp(baseAlpha * uDensityCompensation * apexGuard * nebBoost * revealed, 0.0, 0.96);

  gl_Position = projectionMatrix * mvPos;
}
`;

export const treeParticleFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying float vLayer;
varying float vTwinkle;

void main() {
  if (vAlpha <= 0.003) discard;

  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  if (r > 0.5) discard;

  float shape = 0.0;
  if (vLayer < 0.5) {
    // Velvety fine inner frost cloud
    shape = exp(-r * r * 14.0);
  } else {
    // Needle-sharp micron diamond facet + subtle cross sparkle
    float core = exp(-r * r * 66.0);
    float halo = exp(-r * r * 18.0) * 0.24;
    float crossX = exp(-abs(uv.y) * 36.0) * exp(-abs(uv.x) * 8.5);
    float crossY = exp(-abs(uv.x) * 36.0) * exp(-abs(uv.y) * 8.5);
    float glint = (crossX + crossY) * 0.36 * smoothstep(0.84, 1.45, vTwinkle);
    shape = core + halo + glint;
  }

  float alpha = clamp(shape * vAlpha * clamp(vTwinkle, 0.45, 1.45), 0.0, 1.0);
  if (alpha <= 0.004) discard;

  gl_FragColor = vec4(vColor * (0.82 + 0.25 * shape), alpha);
}
`;
