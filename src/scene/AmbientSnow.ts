import * as THREE from 'three';
import { snowFragmentShader, snowVertexShader } from './shaders/snowShader';
import type { PaletteColors } from '../utils/color';
import type { SnowParticleType } from '../types/config';

function snowTypeToFloat(type: SnowParticleType): number {
  if (type === 'firefly_bokeh') return 1.0;
  if (type === 'sakura_dust') return 2.0;
  return 0.0;
}

export class AmbientSnow {
  public readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private currentMode: number;
  private targetMode: number;

  constructor(count: number, initialType: SnowParticleType, palette: PaletteColors, pixelRatio: number) {
    this.currentMode = snowTypeToFloat(initialType);
    this.targetMode = this.currentMode;

    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const angle = Math.random() * Math.PI * 2;
      const radius = 2.0 + Math.sqrt(Math.random()) * 25.0;
      positions[i3] = Math.cos(angle) * radius;
      positions[i3 + 1] = Math.random() * 18.0;
      positions[i3 + 2] = Math.sin(angle) * radius;

      seeds[i3] = 0.42 + Math.random() * 0.85; // speed
      seeds[i3 + 1] = 1.2 + Math.random() * 2.1; // base size
      seeds[i3 + 2] = Math.random() * Math.PI * 2; // phase
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.material = new THREE.ShaderMaterial({
      vertexShader: snowVertexShader,
      fragmentShader: snowFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uSnowMode: { value: this.currentMode },
        uBeatLow: { value: 0 },
        uSnowColor: { value: palette.snowColor.clone() },
      },
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  public setType(type: SnowParticleType): void {
    this.targetMode = snowTypeToFloat(type);
  }

  public setPixelRatio(pr: number): void {
    this.material.uniforms.uPixelRatio.value = pr;
  }

  public update(dt: number, elapsed: number, palette: PaletteColors, beatLow: number): void {
    this.currentMode += (this.targetMode - this.currentMode) * Math.min(1, dt * 1.8);
    const u = this.material.uniforms;
    u.uTime.value = elapsed;
    u.uSnowMode.value = this.currentMode;
    u.uBeatLow.value = beatLow;
    u.uSnowColor.value.copy(palette.snowColor);
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
