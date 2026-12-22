import * as THREE from 'three';
import { auroraFragmentShader, auroraVertexShader } from './shaders/auroraShader';
import type { PaletteColors } from '../utils/color';

interface MeteorInstance {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  startPos: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
  active: boolean;
}

const meteorVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const meteorFragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uOpacity;

void main() {
  // vUv.x: 0 = tail, 1 = bright leading head; vUv.y: 0..1 across width
  float across = abs(vUv.y - 0.5) * 2.0;
  float core = exp(-across * across * 16.0);
  float tail = pow(clamp(vUv.x, 0.0, 1.0), 2.4);
  float head = smoothstep(0.86, 1.0, vUv.x) * exp(-across * across * 6.0) * 1.4;
  float alpha = (core * tail + head) * uOpacity;
  if (alpha < 0.005) discard;
  vec3 col = mix(uColor, vec3(1.0), smoothstep(0.75, 1.0, vUv.x) * 0.85);
  gl_FragColor = vec4(col * 1.5, clamp(alpha, 0.0, 1.0));
}
`;

export class AuroraDome {
  public readonly group = new THREE.Group();
  private readonly domeMaterial: THREE.ShaderMaterial;
  private readonly meteors: MeteorInstance[] = [];
  private moonOpacityCurrent = 0;
  private moonOpacityTarget = 0;
  private auroraBoost = 0;
  private depthSoftnessCurrent = 0;
  private depthSoftnessTarget = 0;

  constructor(palette: PaletteColors) {
    const geom = new THREE.SphereGeometry(68, 48, 32);
    this.domeMaterial = new THREE.ShaderMaterial({
      vertexShader: auroraVertexShader,
      fragmentShader: auroraFragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uBgTop: { value: palette.bgTop.clone() },
        uBgHorizon: { value: palette.bgHorizon.clone() },
        uAuroraA: { value: palette.auroraA.clone() },
        uAuroraB: { value: palette.auroraB.clone() },
        uAuroraC: { value: palette.auroraC.clone() },
        uAuroraBoost: { value: 0 },
        uBeatLow: { value: 0 },
        uMoonOpacity: { value: 0 },
        uDepthSoftness: { value: 0 },
      },
    });
    const dome = new THREE.Mesh(geom, this.domeMaterial);
    dome.renderOrder = -10;
    this.group.add(dome);

    // Pre-allocate 14 reusable aurora meteor streaks
    const meteorGeom = new THREE.PlaneGeometry(5.6, 0.16);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: meteorVertexShader,
        fragmentShader: meteorFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: palette.shockwave.clone() },
          uOpacity: { value: 0 },
        },
      });
      const mesh = new THREE.Mesh(meteorGeom, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.meteors.push({
        mesh,
        material: mat,
        startPos: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        age: 0,
        lifetime: 1.2,
        active: false,
      });
    }
  }

  public setShowMoon(show: boolean): void {
    this.moonOpacityTarget = show ? 1.0 : 0.0;
  }

  public setDepthSoftness(target: number): void {
    this.depthSoftnessTarget = Math.max(0, Math.min(1, target));
  }

  public triggerAuroraBoost(amount = 1.0): void {
    this.auroraBoost = Math.max(this.auroraBoost, amount);
  }

  public triggerMeteorShower(color: THREE.Color, count = 10): void {
    let spawned = 0;
    for (const m of this.meteors) {
      if (spawned >= count) break;
      if (m.active && spawned > 4) continue;
      m.active = true;
      // Stagger spawn subtly via negative initial age
      m.age = -spawned * (0.09 + Math.random() * 0.08);
      m.lifetime = 0.85 + Math.random() * 0.55;

      const angle = (Math.random() - 0.5) * Math.PI * 1.45 - Math.PI * 0.5;
      const dist = 24 + Math.random() * 14;
      const startY = 12.5 + Math.random() * 8.5;
      m.startPos.set(Math.cos(angle) * dist, startY, Math.sin(angle) * dist);

      // Sweeping diagonal descent across the sky dome
      const dirSign = Math.random() > 0.35 ? 1 : -1;
      m.velocity.set(
        (9.5 + Math.random() * 7.0) * dirSign,
        -(5.2 + Math.random() * 3.8),
        (Math.random() - 0.5) * 4.5
      );

      m.material.uniforms.uColor.value.copy(color);
      m.material.uniforms.uOpacity.value = 0;
      m.mesh.visible = false;
      spawned += 1;
    }
    this.triggerAuroraBoost(0.45);
  }

  public update(dt: number, elapsed: number, palette: PaletteColors, beatLow: number, cameraPos: THREE.Vector3): void {
    const u = this.domeMaterial.uniforms;
    u.uTime.value = elapsed;
    u.uBgTop.value.copy(palette.bgTop);
    u.uBgHorizon.value.copy(palette.bgHorizon);
    u.uAuroraA.value.copy(palette.auroraA);
    u.uAuroraB.value.copy(palette.auroraB);
    u.uAuroraC.value.copy(palette.auroraC);
    u.uBeatLow.value = beatLow;

    this.auroraBoost = Math.max(0, this.auroraBoost - dt * 0.62);
    u.uAuroraBoost.value = this.auroraBoost;

    this.moonOpacityCurrent += (this.moonOpacityTarget - this.moonOpacityCurrent) * Math.min(1, dt * 2.0);
    u.uMoonOpacity.value = this.moonOpacityCurrent;

    this.depthSoftnessCurrent += (this.depthSoftnessTarget - this.depthSoftnessCurrent) * Math.min(1, dt * 4.0);
    u.uDepthSoftness.value = this.depthSoftnessCurrent;

    // Update active meteor shower streaks
    for (const m of this.meteors) {
      if (!m.active) continue;
      m.age += dt;
      if (m.age < 0) continue;
      if (m.age >= m.lifetime) {
        m.active = false;
        m.mesh.visible = false;
        continue;
      }
      const p = m.age / m.lifetime;
      const pos = m.mesh.position;
      pos.copy(m.startPos).addScaledVector(m.velocity, m.age);

      // Align streak plane along velocity vector facing camera
      const dir = m.velocity.clone().normalize();
      const toCam = cameraPos.clone().sub(pos).normalize();
      const side = new THREE.Vector3().crossVectors(dir, toCam).normalize();
      const normal = new THREE.Vector3().crossVectors(side, dir).normalize();
      const mat4 = new THREE.Matrix4().makeBasis(dir, side, normal);
      m.mesh.quaternion.setFromRotationMatrix(mat4);

      const env = Math.sin(p * Math.PI);
      m.material.uniforms.uOpacity.value = env * 0.96;
      m.mesh.visible = true;
    }
  }

  public prepareWarmup(): () => void {
    const prev = this.meteors.map((m) => ({
      vis: m.mesh.visible,
      op: m.material.uniforms.uOpacity.value as number,
      scale: m.mesh.scale.clone(),
    }));
    for (const m of this.meteors) {
      m.mesh.visible = true;
      m.material.uniforms.uOpacity.value = 0.01;
      m.mesh.scale.setScalar(0.0001);
    }
    return () => {
      this.meteors.forEach((m, i) => {
        m.mesh.visible = prev[i].vis;
        m.material.uniforms.uOpacity.value = prev[i].op;
        m.mesh.scale.copy(prev[i].scale);
      });
    };
  }

  public dispose(): void {
    this.domeMaterial.dispose();
    for (const m of this.meteors) {
      m.material.dispose();
    }
  }
}
