export const auroraVertexShader = /* glsl */ `
varying vec3 vWorldDir;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/**
 * V3 Seamless 3D Vertical Hanging Silk Aurora Curtains + Seamless 3D Starfield +
 * Photographic Crescent/Gibbous Cold Moon:
 * ZERO atan(dir.z, dir.x) anywhere -> 100% mathematically seamless across all 360 degrees!
 */
export const auroraFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vWorldDir;

uniform float uTime;
uniform vec3 uBgTop;
uniform vec3 uBgHorizon;
uniform vec3 uAuroraA; // Translucent emerald-cyan lower curtain hem
uniform vec3 uAuroraB; // Ethereal deep indigo-violet upper veil
uniform vec3 uAuroraC; // Silky sapphire-teal mid curtain
uniform float uAuroraBoost;
uniform float uBeatLow;
uniform float uMoonOpacity;
uniform float uDepthSoftness;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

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

float fbm3(vec3 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += noise3(p) * amp;
    p = p * 2.03 + vec3(1.7, 3.1, 2.3);
    amp *= 0.5;
  }
  return v;
}

float ridgedFbm3(vec3 p) {
  float v = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 4; i++) {
    float n = noise3(p);
    float ridge = 1.0 - abs(n * 2.0 - 1.0);
    v += ridge * ridge * amp;
    p = p * vec3(1.92, 1.92, 1.32) + vec3(1.7, 2.9, 3.1);
    amp *= 0.48;
  }
  return v;
}

/**
 * Seamless 3D vertical silk aurora drapery sampled purely via unit circle direction
 * horizDir = vec2(cos(az), sin(az)) — zero -pi/+pi discontinuity anywhere on the sky dome!
 */
vec3 hangingSilkCurtain(vec2 horizDir, float elev, float baseElev, float heightSpan, float phase, float speed) {
  // Smooth continuous azimuth drift via 2D rotation on the unit circle S^1
  vec2 dRot = rot2(uTime * speed * 0.42 + phase) * horizDir;
  vec2 dRotSlow = rot2(-uTime * speed * 0.24 + phase * 1.6) * horizDir;

  // Seamless undulating lower hem using 3D noise on unit circle (zero non-integer atan waves!)
  float hemNoiseA = noise3(vec3(dRot * 1.45, phase * 1.3 + uTime * 0.03));
  float hemNoiseB = noise3(vec3(dRotSlow * 3.1, phase * 2.7 - uTime * 0.025));
  float hemWave = (hemNoiseA - 0.5) * 0.16 + (hemNoiseB - 0.5) * 0.075;

  float h = (elev - (baseElev + hemWave)) / heightSpan;
  if (h < -0.05 || h > 1.25) return vec3(0.0);

  // Seamless dark-night breathing gaps along azimuth
  float fold = noise3(vec3(dRotSlow * 1.25, phase * 0.9 + 4.1));
  float foldPresence = smoothstep(0.24, 0.80, fold);

  // True VERTICAL silk light filaments: high frequency on horizontal unit circle, low vertical drift
  float sway = sin(elev * 3.4 + uTime * speed * 0.55 + phase) * 0.13;
  vec2 rayDir = rot2(sway + uTime * speed * 0.16 + phase * 0.5) * horizDir;
  float f1 = ridgedFbm3(vec3(rayDir * 4.4 + vec2(phase, -phase * 0.6), h * 0.34 - uTime * 0.04));
  float f2 = ridgedFbm3(vec3(rot2(-uTime * speed * 0.12) * rayDir * 8.6 + vec2(phase * 1.7, 3.1), h * 0.50));

  float sharpness = mix(2.35, 1.35, uDepthSoftness);
  float filaments = pow(clamp(f1, 0.0, 1.0), sharpness) * 0.78
                  + pow(clamp(f2, 0.0, 1.0), sharpness + 0.55) * 0.46;

  // Vertical silk intensity envelope: luminous crisp lower hem -> wispy translucent upper veil
  float lowerHem = smoothstep(-0.02, 0.12, h) * exp(-max(0.0, h) * 3.05);
  float midVeil = smoothstep(0.02, 0.28, h) * smoothstep(1.08, 0.22, h);

  // Spectral gradient: translucent emerald-cyan hem -> sapphire mid -> violet upper tips
  vec3 tint = mix(uAuroraA, uAuroraC, smoothstep(0.06, 0.46, h));
  tint = mix(tint, uAuroraB, smoothstep(0.38, 0.95, h));

  float intensity = foldPresence * (0.20 + 0.96 * filaments) * (lowerHem * 1.16 + midVeil * 0.68);
  return tint * intensity;
}

/**
 * Seamless 3D isotropic lattice star layer sampled directly on 3D unit vector dir
 * (zero spherical seam, zero polar pinching).
 */
vec3 sampleStarLayer(vec3 dir, float scale, float threshold, float elev) {
  vec3 g = dir * scale;
  vec3 id = floor(g);
  vec3 f = fract(g) - 0.5;
  float rnd = hash31(id);
  if (rnd <= threshold) return vec3(0.0);

  vec3 jitter = (vec3(
    hash31(id + vec3(11.3, 2.1, 7.4)),
    hash31(id + vec3(29.7, 13.5, 4.9)),
    hash31(id + vec3(5.8, 37.2, 19.3))
  ) - 0.5) * 0.52;

  float d = length(f - jitter);
  float starRadius = mix(0.092, 0.145, uDepthSoftness);
  float star = smoothstep(starRadius, 0.012, d);
  float twinkle = 0.58 + 0.42 * sin(uTime * (1.2 + rnd * 3.2) + rnd * 62.0);
  float starFade = smoothstep(0.025, 0.20, elev);
  vec3 starTint = mix(vec3(0.84, 0.93, 1.0), vec3(1.0, 0.95, 0.88), fract(rnd * 31.7));
  return starTint * star * twinkle * starFade * (0.36 + 0.58 * fract(rnd * 13.1)) * mix(1.0, 0.55, uDepthSoftness);
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float elev = clamp(dir.y, -0.1, 1.0);

  // Deep obsidian sky melting cleanly into subtle cold mist at horizon
  float horizMask = pow(1.0 - clamp(elev, 0.0, 1.0), 4.6);
  vec3 col = mix(uBgTop, uBgHorizon, horizMask);

  if (elev > 0.01) {
    // Seamless 2D horizontal direction on unit circle (never discontinuous!)
    float xzLen = length(dir.xz);
    vec2 horizDir = xzLen > 0.0001 ? dir.xz / xzLen : vec2(1.0, 0.0);

    // Dual-scale seamless 3D starfield
    col += sampleStarLayer(dir, 78.0, 0.968, elev);
    col += sampleStarLayer(vec3(dir.z, dir.y, -dir.x), 124.0, 0.976, elev) * 0.72;

    // Three layered seamless vertical silk aurora curtains
    float boost = 1.0 + uAuroraBoost * 0.85 + uBeatLow * 0.10;
    vec3 c1 = hangingSilkCurtain(horizDir, elev, 0.16, 0.42, 0.35, 0.10);
    vec3 c2 = hangingSilkCurtain(horizDir, elev, 0.24, 0.46, 2.35, -0.075) * 0.78;
    vec3 c3 = hangingSilkCurtain(horizDir, elev, 0.30, 0.40, 4.55, 0.062) * 0.54;

    float horizonSoft = smoothstep(0.05, 0.18, elev) * smoothstep(0.95, 0.52, elev);
    col += (c1 + c2 + c3) * horizonSoft * 0.68 * boost;

    // Refined poetic photographic Cold Moon (framed clearly in upper-left velvet sky & reflected in black ice)
    if (uMoonOpacity > 0.005) {
      vec3 moonDir = normalize(vec3(-0.36, 0.21, -0.91));
      float mDot = dot(dir, moonDir);

      // Build tangent basis around moon center for exact spherical lunar geometry
      vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
      vec3 mUp = cross(moonDir, mRight);
      float moonAngularRadius = 0.0245; // Delicate ~1.4 deg poetic distant moon (zero oversized sticker!)
      vec2 mLocal = vec2(dot(dir, mRight), dot(dir, mUp)) / moonAngularRadius;
      float r2 = dot(mLocal, mLocal);

      vec3 moonColor = vec3(0.0);
      if (mDot > 0.99 && r2 < 1.18) {
        float edgeMask = smoothstep(1.02, 0.91, sqrt(r2));
        float zSurf = sqrt(max(0.0001, 1.0 - min(r2, 0.999)));
        vec3 mNormal = normalize(vec3(mLocal, zSurf));

        // Soft waning gibbous lunar phase shadow + subtle cool earthshine on dark limb
        vec3 sunDir = normalize(vec3(0.64, 0.24, 0.73));
        float ndl = dot(mNormal, sunDir);
        float phaseTerminator = smoothstep(-0.14, 0.56, ndl);
        float earthshine = 0.08;
        float limbSoft = pow(zSurf, 0.40);

        // Multi-scale lunar maria & frost crater highlands
        float mariaLarge = fbm3(mNormal * 2.6 + vec3(3.2, 1.4, -2.1));
        float mariaDetail = fbm3(mNormal * 6.8 + vec3(-1.5, 4.7, 2.8));
        float mariaMask = smoothstep(0.34, 0.68, mariaLarge * 0.68 + mariaDetail * 0.32);

        vec3 highlandCol = vec3(0.86, 0.90, 0.97);
        vec3 mariaCol = vec3(0.46, 0.53, 0.65);
        vec3 surfaceAlbedo = mix(mariaCol, highlandCol, mariaMask);

        // Restrained luminance (< 0.80) so moon stays crisp & sculpted without blooming into a white disc
        vec3 litSurface = surfaceAlbedo * (earthshine + phaseTerminator * 0.78) * limbSoft;
        float rimCrescent = pow(1.0 - zSurf, 2.2) * smoothstep(0.05, 0.65, ndl) * 0.22;
        moonColor += (litSurface + vec3(0.88, 0.93, 1.0) * rimCrescent) * edgeMask;
      }

      // Gossamer ice-mist atmospheric lunar corona & restrained outer night haze
      float innerCorona = pow(max(0.0, mDot), 1500.0) * 0.24;
      float outerHaze = pow(max(0.0, mDot), 58.0) * 0.11;
      moonColor += vec3(0.76, 0.84, 0.96) * innerCorona
                 + mix(uAuroraB, vec3(0.90, 0.72, 0.80), 0.32) * outerHaze;

      col += moonColor * uMoonOpacity;
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;
