import { Uniform } from 'three';
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';

const radialBlurFragmentShader = /* glsl */ `
uniform float uRadialBlur;
uniform float uGrainAmount;
uniform float uTime;

float radialNoiseHash(vec2 co) {
  return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 col = inputColor.rgb;

  // Short 0.18s cinema radial motion blur synced to Whip Pull-Back
  if (uRadialBlur > 0.0005) {
    vec2 centered = uv - 0.5;
    vec2 dir = centered * uRadialBlur * 0.092;
    vec3 baseSample = texture2D(inputBuffer, uv).rgb;
    // Preserve outer-edge chromatic dispersion applied earlier in the unified EffectPass
    vec3 chromaDelta = col - baseSample;

    vec3 acc = baseSample;
    float wSum = 1.0;
    for (int i = 1; i < 8; i++) {
      float fi = float(i) / 7.0;
      float w = 1.0 - fi * 0.44;
      vec2 sampleUv = clamp(uv - dir * fi, 0.001, 0.999);
      acc += texture2D(inputBuffer, sampleUv).rgb * w;
      wSum += w;
    }
    col = max(vec3(0.0), acc / wSum + chromaDelta);
  }

  // Ultra-fine anti-banding film grain
  if (uGrainAmount > 0.0001) {
    float grain = (radialNoiseHash(uv + fract(uTime * 0.17)) - 0.5) * uGrainAmount;
    col = max(vec3(0.0), col + grain);
  }

  outputColor = vec4(col, inputColor.a);
}
`;

/**
 * Lightweight custom radial zoom blur + subtle anti-banding grain Effect.
 * Uses EffectAttribute.NONE so it merges cleanly alongside ChromaticAberrationEffect,
 * BloomEffect, VignetteEffect, and ToneMappingEffect inside a single unified EffectPass.
 */
export class RadialBlurEffect extends Effect {
  private readonly blurUniform: Uniform<number>;
  private readonly grainUniform: Uniform<number>;
  private readonly timeUniform: Uniform<number>;

  constructor({ radialBlur = 0.0, grainAmount = 0.0075 } = {}) {
    const blurUniform = new Uniform(radialBlur);
    const grainUniform = new Uniform(grainAmount);
    const timeUniform = new Uniform(0.0);

    super('RadialBlurEffect', radialBlurFragmentShader, {
      blendFunction: BlendFunction.SRC,
      attributes: EffectAttribute.NONE,
      uniforms: new Map<string, Uniform<number>>([
        ['uRadialBlur', blurUniform],
        ['uGrainAmount', grainUniform],
        ['uTime', timeUniform],
      ]),
    });

    this.blurUniform = blurUniform;
    this.grainUniform = grainUniform;
    this.timeUniform = timeUniform;
  }

  public get radialBlur(): number {
    return this.blurUniform.value;
  }

  public set radialBlur(value: number) {
    this.blurUniform.value = value;
  }

  public get time(): number {
    return this.timeUniform.value;
  }

  public set time(value: number) {
    this.timeUniform.value = value;
  }

  public get grainAmount(): number {
    return this.grainUniform.value;
  }

  public set grainAmount(value: number) {
    this.grainUniform.value = value;
  }
}
