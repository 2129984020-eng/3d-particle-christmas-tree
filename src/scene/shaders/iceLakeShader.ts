export const iceLakeVertexShader = /* glsl */ `
uniform mat4 uTextureMatrix;

varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vReflectCoord = uTextureMatrix * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const iceLakeFragmentShader = /* glsl */ `
precision highp float;

varying vec4 vReflectCoord;
varying vec3 vWorldPos;
varying vec2 vUv;

uniform sampler2D uReflectMap;
uniform float uTime;
uniform vec3 uLakeTint;
uniform vec3 uFogColor;
uniform vec3 uShockwaveColor;

// 3 positional delicate ice-ripple slots (Bounce 1, Bounce 2, Waterfall / Star Shower)
uniform vec2 uWaveOrigin0;
uniform float uWaveAge0;
uniform float uWaveStrength0;
uniform float uWaveSpeed0;

uniform vec2 uWaveOrigin1;
uniform float uWaveAge1;
uniform float uWaveStrength1;
uniform float uWaveSpeed1;

uniform vec2 uWaveOrigin2;
uniform float uWaveAge2;
uniform float uWaveStrength2;
uniform float uWaveSpeed2;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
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

/**
 * Multi-crest delicate crystalline water/ice ripple expanding from exact (x, z) impact point.
 * Returns vec2(luminousCrest, radialUvPerturb).
 */
vec2 crystalRipple(vec2 xz, vec2 origin, float age, float strength, float speed) {
  if (age < 0.0 || strength <= 0.001) return vec2(0.0);
  float dist = length(xz - origin);
  float r1 = age * speed;
  float r2 = max(0.0, r1 - 0.42);
  float r3 = max(0.0, r1 - 0.84);

  float crest1 = exp(-pow((dist - r1) / 0.065, 2.0));
  float crest2 = exp(-pow((dist - r2) / 0.085, 2.0)) * 0.48 * step(0.08, age);
  float crest3 = exp(-pow((dist - r3) / 0.11, 2.0)) * 0.24 * step(0.18, age);

  // Subtle continuous glass-ice shimmer without beaded dots
  float ang = atan(xz.y - origin.y, xz.x - origin.x);
  float facet = 0.88 + 0.12 * sin(ang * 8.0 + dist * 2.2);

  float decay = exp(-age * 1.15) * exp(-dist * 0.16) * strength;
  float lum = (crest1 + crest2 + crest3) * facet * decay;
  float perturb = (crest1 - crest2 * 0.45) * decay * 0.007;
  return vec2(lum, perturb);
}

void main() {
  float dist = length(vWorldPos.xz);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndv = clamp(viewDir.y, 0.0, 1.0);

  // Ultra-fine black glacial micro-frost (ZERO squiggly contour lines, ZERO base disc!)
  float frostA = noise2(vWorldPos.xz * 7.5);
  float frostB = noise2(vWorldPos.xz * 19.0 + vec2(11.3, -6.7));
  float microFrost = frostA * 0.6 + frostB * 0.4;

  // Evaluate all 3 positional ripple rings
  vec2 rip0 = crystalRipple(vWorldPos.xz, uWaveOrigin0, uWaveAge0, uWaveStrength0, uWaveSpeed0);
  vec2 rip1 = crystalRipple(vWorldPos.xz, uWaveOrigin1, uWaveAge1, uWaveStrength1, uWaveSpeed1);
  vec2 rip2 = crystalRipple(vWorldPos.xz, uWaveOrigin2, uWaveAge2, uWaveStrength2, uWaveSpeed2);

  float totalPerturb = rip0.y + rip1.y + rip2.y;
  vec2 dir0 = normalize(vWorldPos.xz - uWaveOrigin0 + vec2(0.0001));
  vec2 dir1 = normalize(vWorldPos.xz - uWaveOrigin1 + vec2(0.0001));
  vec2 dir2 = normalize(vWorldPos.xz - uWaveOrigin2 + vec2(0.0001));
  vec2 rippleOffset = dir0 * rip0.y + dir1 * rip1.y + dir2 * rip2.y;

  // Crisp mirror UV with whisper-subtle micro-frost & live ripple refraction
  vec2 projUv = vReflectCoord.xy / max(vReflectCoord.w, 0.0001);
  vec2 frostDistort = vec2(microFrost - 0.5, frostB - 0.5) * 0.0014;
  vec2 uv0 = clamp(projUv + frostDistort + rippleOffset, 0.001, 0.999);
  vec2 uv1 = clamp(projUv + frostDistort * 1.4 + rippleOffset + vec2(0.0009, 0.0006), 0.001, 0.999);
  vec2 uv2 = clamp(projUv + frostDistort * 1.4 + rippleOffset - vec2(0.0009, 0.0006), 0.001, 0.999);

  vec3 rawRefl = texture2D(uReflectMap, uv0).rgb * 0.64
               + texture2D(uReflectMap, uv1).rgb * 0.18
               + texture2D(uReflectMap, uv2).rgb * 0.18;

  // Filmic shoulder preserves crisp high-contrast black ice mirror without milky haze
  vec3 refl = rawRefl / (vec3(1.0) + rawRefl * 0.35);

  // Pure obsidian mirror ice: dark crystal depth at steep angles, crisp reflection toward horizon
  float fresnel = mix(0.42, 0.86, pow(1.0 - ndv, 2.35));
  vec3 obsidianIce = uLakeTint * (0.28 + 0.16 * microFrost);
  vec3 col = mix(obsidianIce, refl * 0.88, fresnel);

  // Delicate luminous ripple reflections (NO solid disc, purely crisp ring crests!)
  float totalRippleLum = rip0.x * 0.95 + rip1.x * 1.05 + rip2.x * 0.90;
  col += uShockwaveColor * totalRippleLum * (0.72 + 0.35 * microFrost + abs(totalPerturb) * 18.0);

  // Subtle cold horizon mist dissolve (zero visible geometry boundary)
  float horizonFade = smoothstep(13.0, 38.0, dist);
  col = mix(col, uFogColor, horizonFade);

  float edgeAlpha = 1.0 - smoothstep(32.0, 48.0, dist);
  gl_FragColor = vec4(col, edgeAlpha);
}
`;
