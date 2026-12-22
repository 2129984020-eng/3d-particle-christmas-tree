import * as THREE from 'three';
import { iceLakeFragmentShader, iceLakeVertexShader } from './shaders/iceLakeShader';
import type { PaletteColors } from '../utils/color';

interface WaveState {
  origin: THREE.Vector2;
  age: number;
  strength: number;
  speed: number;
}

export class IceLake {
  public readonly group = new THREE.Group();
  public readonly lakeMesh: THREE.Mesh;
  private readonly lakeMaterial: THREE.ShaderMaterial;
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly textureMatrix = new THREE.Matrix4();
  private readonly tmpLookDir = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();

  private readonly waves: [WaveState, WaveState, WaveState] = [
    { origin: new THREE.Vector2(0, 0), age: -1, strength: 0, speed: 3.4 },
    { origin: new THREE.Vector2(0, 0), age: -1, strength: 0, speed: 3.8 },
    { origin: new THREE.Vector2(0, 0), age: -1, strength: 0, speed: 6.4 },
  ];

  private reflectionScale: number;

  private static supportsHalfFloatRenderTarget(renderer: THREE.WebGLRenderer): boolean {
    const gl = renderer.getContext();
    if (renderer.capabilities.isWebGL2) {
      return Boolean(
        gl.getExtension('EXT_color_buffer_half_float') ||
        gl.getExtension('EXT_color_buffer_float')
      );
    }
    return Boolean(
      gl.getExtension('OES_texture_half_float') &&
      gl.getExtension('OES_texture_half_float_linear') &&
      gl.getExtension('EXT_color_buffer_half_float')
    );
  }

  constructor(
    renderer: THREE.WebGLRenderer,
    palette: PaletteColors,
    width: number,
    height: number,
    reflectionScale: number
  ) {
    this.reflectionScale = reflectionScale;
    const rtW = Math.max(256, Math.floor(width * reflectionScale));
    const rtH = Math.max(256, Math.floor(height * reflectionScale));
    const rtType = IceLake.supportsHalfFloatRenderTarget(renderer)
      ? THREE.HalfFloatType
      : THREE.UnsignedByteType;

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: true,
    });

    const lakeGeo = new THREE.CircleGeometry(54, 96);
    lakeGeo.rotateX(-Math.PI / 2);

    this.lakeMaterial = new THREE.ShaderMaterial({
      vertexShader: iceLakeVertexShader,
      fragmentShader: iceLakeFragmentShader,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uReflectMap: { value: this.renderTarget.texture },
        uTextureMatrix: { value: this.textureMatrix },
        uTime: { value: 0 },
        uLakeTint: { value: palette.lakeTint.clone() },
        uFogColor: { value: palette.fog.clone() },
        uShockwaveColor: { value: palette.shockwave.clone() },
        uWaveOrigin0: { value: this.waves[0].origin },
        uWaveAge0: { value: -1.0 },
        uWaveStrength0: { value: 0.0 },
        uWaveSpeed0: { value: 3.4 },
        uWaveOrigin1: { value: this.waves[1].origin },
        uWaveAge1: { value: -1.0 },
        uWaveStrength1: { value: 0.0 },
        uWaveSpeed1: { value: 3.8 },
        uWaveOrigin2: { value: this.waves[2].origin },
        uWaveAge2: { value: -1.0 },
        uWaveStrength2: { value: 0.0 },
        uWaveSpeed2: { value: 6.4 },
      },
    });

    this.lakeMesh = new THREE.Mesh(lakeGeo, this.lakeMaterial);
    this.lakeMesh.position.y = 0;
    this.lakeMesh.renderOrder = 0;
    this.group.add(this.lakeMesh);
  }

  public triggerRipple(
    slot: 0 | 1 | 2,
    x: number,
    z: number,
    strength = 1.0,
    speed = 4.2
  ): void {
    const w = this.waves[slot];
    w.origin.set(x, z);
    w.age = 0.001;
    w.strength = strength;
    w.speed = speed;
  }

  public resetRipples(): void {
    for (const w of this.waves) {
      w.age = -1;
      w.strength = 0;
    }
  }

  public resize(width: number, height: number, reflectionScale?: number): void {
    if (reflectionScale !== undefined) {
      this.reflectionScale = reflectionScale;
    }
    const rtW = Math.max(256, Math.floor(width * this.reflectionScale));
    const rtH = Math.max(256, Math.floor(height * this.reflectionScale));
    this.renderTarget.setSize(rtW, rtH);
  }

  public update(dt: number, elapsed: number, palette: PaletteColors): void {
    const u = this.lakeMaterial.uniforms;
    u.uTime.value = elapsed;
    u.uLakeTint.value.copy(palette.lakeTint);
    u.uFogColor.value.copy(palette.fog);
    u.uShockwaveColor.value.copy(palette.shockwave);

    for (let i = 0; i < 3; i++) {
      const w = this.waves[i];
      if (w.age >= 0) {
        w.age += dt;
        if (w.age > 4.6) {
          w.age = -1;
          w.strength = 0;
        }
      }
    }

    u.uWaveAge0.value = this.waves[0].age;
    u.uWaveStrength0.value = this.waves[0].strength;
    u.uWaveSpeed0.value = this.waves[0].speed;

    u.uWaveAge1.value = this.waves[1].age;
    u.uWaveStrength1.value = this.waves[1].strength;
    u.uWaveSpeed1.value = this.waves[1].speed;

    u.uWaveAge2.value = this.waves[2].age;
    u.uWaveStrength2.value = this.waves[2].strength;
    u.uWaveSpeed2.value = this.waves[2].speed;
  }

  /**
   * Renders real-time planar mirror reflection across y = 0 into the ice lake's RenderTarget.
   */
  public renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera
  ): void {
    if (mainCamera.position.y <= 0.05) return;

    this.lakeMesh.visible = false;

    this.virtualCamera.fov = mainCamera.fov;
    this.virtualCamera.aspect = mainCamera.aspect;
    this.virtualCamera.near = mainCamera.near;
    this.virtualCamera.far = mainCamera.far;
    this.virtualCamera.updateProjectionMatrix();

    const pos = mainCamera.position;
    this.virtualCamera.position.set(pos.x, -pos.y, pos.z);

    this.tmpLookDir.set(0, 0, -1).applyQuaternion(mainCamera.quaternion);
    this.tmpTarget.copy(pos).add(this.tmpLookDir);
    this.tmpTarget.y = -this.tmpTarget.y;

    this.tmpUp.set(0, 1, 0).applyQuaternion(mainCamera.quaternion);
    this.tmpUp.y = -this.tmpUp.y;
    this.virtualCamera.up.copy(this.tmpUp);
    this.virtualCamera.lookAt(this.tmpTarget);
    this.virtualCamera.updateMatrixWorld();

    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(this.virtualCamera.projectionMatrix);
    this.textureMatrix.multiply(this.virtualCamera.matrixWorldInverse);
    this.lakeMaterial.uniforms.uTextureMatrix.value.copy(this.textureMatrix);

    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(scene, this.virtualCamera);
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;

    this.lakeMesh.visible = true;
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.lakeMaterial.dispose();
    this.lakeMesh.geometry.dispose();
  }
}
