export const snowVertexShader = /* glsl */ `
attribute vec3 aSeed; // x: speed, y: size, z: phase

uniform float uTime;
uniform float uPixelRatio;
uniform float uSnowMode; // 0.0 = fine_snow, 1.0 = firefly_bokeh, 2.0 = sakura_dust
uniform float uBeatLow;
uniform vec3 uSnowColor;

varying float vAlpha;
varying float vMode;
varying float vPhase;
varying vec3 vTint;

void main() {
  vec3 pos = position;
  float speed = aSeed.x;
  float size = aSeed.y;
  float phase = aSeed.z;

  // Mode 0: gentle winter snowfall downward
  // Mode 1: buoyant jazz fireflies rising & swaying lazily
  // Mode 2: diagonal sakura stardust drift
  float fallDir = mix(-1.0, 0.32, clamp(uSnowMode, 0.0, 1.0));
  float yRange = 18.0;
  float y = mod(pos.y + uTime * speed * fallDir + yRange * 2.0, yRange) + 0.25;

  float swayAmp = mix(0.45, 0.95, clamp(uSnowMode, 0.0, 1.0));
  float x = pos.x + sin(uTime * (0.35 + speed * 0.25) + phase) * swayAmp;
  float z = pos.z + cos(uTime * (0.28 + speed * 0.20) + phase * 1.3) * swayAmp;

  if (uSnowMode > 1.2) {
    // Diagonal sakura breeze
    float sakuraFactor = smoothstep(1.2, 2.0, uSnowMode);
    x = mod(x + uTime * 0.8 * sakuraFactor + 26.0, 52.0) - 26.0;
  }

  vec3 finalPos = vec3(x, y, z);
  vec4 mvPos = modelViewMatrix * vec4(finalPos, 1.0);
  float dist = max(1.5, -mvPos.z);

  // Depth-of-field bokeh enlargement when very close or in firefly mode
  float fireflyFactor = 1.0 - abs(uSnowMode - 1.0);
  float fireflyActive = clamp(fireflyFactor, 0.0, 1.0);
  float beatPulse = 1.0 + uBeatLow * 0.72 * fireflyActive;

  float dofBoost = smoothstep(7.5, 2.5, dist) * 1.45;
  float basePt = size * mix(1.0, 2.25, fireflyActive) * beatPulse * (1.0 + dofBoost);
  gl_PointSize = clamp(basePt * uPixelRatio * (18.0 / dist), 1.5, 36.0);

  // Soft vertical & distance attenuation
  float fadeY = smoothstep(0.25, 1.5, y) * smoothstep(18.0, 15.2, y);
  float fadeNear = smoothstep(1.2, 3.2, dist);
  float fadeFar = smoothstep(34.0, 12.0, dist);
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.8 + speed) + phase * 9.0);

  vAlpha = fadeY * fadeNear * fadeFar * mix(0.68, 0.92, fireflyActive) * mix(1.0, twinkle, 0.45 + 0.4 * fireflyActive);
  vMode = uSnowMode;
  vPhase = phase;
  vTint = uSnowColor;

  gl_Position = projectionMatrix * mvPos;
}
`;

export const snowFragmentShader = /* glsl */ `
precision highp float;

varying float vAlpha;
varying float vMode;
varying float vPhase;
varying vec3 vTint;

void main() {
  if (vAlpha <= 0.005) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  if (r > 0.5) discard;

  float fireflyActive = clamp(1.0 - abs(vMode - 1.0), 0.0, 1.0);

  // Fine snow: soft crystalline circle; Firefly bokeh: warm luminous orb with gentle bokeh ring
  float snowDisc = exp(-r * r * 14.0);
  float bokehCore = exp(-r * r * 10.0) * 0.75 + smoothstep(0.46, 0.34, r) * smoothstep(0.18, 0.36, r) * 0.42;
  float mask = mix(snowDisc, bokehCore, fireflyActive);

  vec3 col = mix(vTint, vTint * vec3(1.08, 0.98, 0.85), fireflyActive * 0.5);
  gl_FragColor = vec4(col, mask * vAlpha);
}
`;
