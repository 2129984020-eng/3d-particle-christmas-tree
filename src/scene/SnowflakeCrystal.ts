import * as THREE from 'three';
import type { PaletteColors } from '../utils/color';

const glintVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Razor-sharp delicate optical cross-glint (never blurs or hides the 3D crystal branches)
const glintFragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uTime;
uniform float uBurst;
uniform float uOpacity;

void main() {
  if (uOpacity <= 0.004) discard;
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;

  float edgeMask = smoothstep(0.98, 0.35, r);
  float breath = 0.88 + 0.12 * sin(uTime * 2.6) + uBurst * 1.35;

  float pinpoint = exp(-r * r * 120.0) * (0.95 + uBurst * 0.9);
  float softHalo = exp(-r * r * 18.0) * (0.14 + uBurst * 0.25);

  float hRay = exp(-abs(p.y) * 58.0) * exp(-abs(p.x) * (3.6 - uBurst * 1.1));
  float vRay = exp(-abs(p.x) * 58.0) * exp(-abs(p.y) * (4.2 - uBurst * 1.1));
  vec2 d1 = vec2(p.x + p.y, p.x - p.y) * 0.7071;
  float diag = (exp(-abs(d1.y) * 68.0) * exp(-abs(d1.x) * 7.5)
              + exp(-abs(d1.x) * 68.0) * exp(-abs(d1.y) * 7.5)) * 0.28;

  float glow = (pinpoint + softHalo + (hRay * 0.72 + vRay * 0.58 + diag) * (0.55 + uBurst * 1.0)) * edgeMask;
  vec3 col = mix(uColor, vec3(1.0), clamp(glow * 0.55, 0.0, 0.92));
  float alpha = clamp(glow * uOpacity * breath, 0.0, 1.0);
  if (alpha < 0.004) discard;

  gl_FragColor = vec4(col * (1.0 + uBurst * 0.55), alpha);
}
`;

interface SplashBurst {
  points: THREE.Points;
  velocities: Float32Array;
  material: THREE.PointsMaterial;
  age: number;
  lifetime: number;
  active: boolean;
}

/**
 * Intricate procedural 3D six-fold faceted hexagonal ice-crystal snowflake.
 * Serves continuously across the entire V2 narrative:
 *   1. Standby centerpiece hovering cleanly in aurora night (zero surrounding circles)
 *   2. Jelly-spring two-bounce intro with micro-diamond ice splashes
 *   3. 5.5-turn spiral ascent weaving the single sharp ribbon
 *   4. Permanent sculpted top star of the Christmas tree (clickable for aurora meteor shower)
 */
export class SnowflakeCrystal {
  public readonly root = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();
  public readonly hitMesh: THREE.Mesh;
  public readonly splashGroup = new THREE.Group();

  private readonly crystalMesh: THREE.Mesh;
  private readonly edgeLines: THREE.LineSegments;
  private readonly crystalMat: THREE.MeshPhysicalMaterial;
  private readonly edgeMat: THREE.LineBasicMaterial;
  private readonly glintPlane: THREE.Mesh;
  private readonly glintMat: THREE.ShaderMaterial;

  private readonly splashes: SplashBurst[] = [];
  private burstIntensity = 0;
  private opacity = 1;

  constructor(palette: PaletteColors) {
    const geom = this.buildFacetedSnowflakeGeometry();

    // High-clarity faceted ice crystal material with sharp specular edges
    this.crystalMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f4fbff'),
      emissive: palette.treeCore.clone(),
      emissiveIntensity: 0.42,
      roughness: 0.07,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 1.0,
      transparent: true,
      opacity: 0.96,
      flatShading: true,
    });

    this.crystalMesh = new THREE.Mesh(geom, this.crystalMat);
    this.crystalMesh.renderOrder = 6;
    this.bodyPivot.add(this.crystalMesh);

    // Razor-sharp crystalline specular ridge edges so all 6 dendritic branches pop cleanly
    const edgesGeo = new THREE.EdgesGeometry(geom, 24);
    this.edgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
    });
    this.edgeLines = new THREE.LineSegments(edgesGeo, this.edgeMat);
    this.bodyPivot.add(this.edgeLines);

    // Subtle pinpoint optical cross-glint (never blurs out the delicate crystal arms)
    this.glintMat = new THREE.ShaderMaterial({
      vertexShader: glintVertexShader,
      fragmentShader: glintFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: palette.treeCore.clone() },
        uTime: { value: 0 },
        uBurst: { value: 0 },
        uOpacity: { value: 0.85 },
      },
    });
    this.glintPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), this.glintMat);
    this.glintPlane.renderOrder = 7;
    this.bodyPivot.add(this.glintPlane);

    // Generous click target when anchored at tree apex (Layer 1: raycast-only)
    this.hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.75, 10, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    this.hitMesh.layers.set(1);
    this.hitMesh.userData = { interactive: 'topStar' };
    this.bodyPivot.add(this.hitMesh);

    this.root.add(this.bodyPivot);

    // Pre-allocate 3 micro-diamond splash bursts with soft circular sparkle texture (zero square pixels!)
    const splashTex = this.createMicroDiamondTexture();
    for (let i = 0; i < 3; i++) {
      const count = 56;
      const pos = new Float32Array(count * 3);
      const vel = new Float32Array(count * 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.PointsMaterial({
        color: new THREE.Color('#e6f7ff'),
        map: splashTex,
        size: 0.11,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pts = new THREE.Points(g, m);
      pts.visible = false;
      this.splashGroup.add(pts);
      this.splashes.push({
        points: pts,
        velocities: vel,
        material: m,
        age: 0,
        lifetime: 0.72,
        active: false,
      });
    }
  }

  private createMicroDiamondTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.24, 'rgba(220,245,255,0.92)');
    grad.addColorStop(0.55, 'rgba(155,220,255,0.28)');
    grad.addColorStop(1, 'rgba(155,220,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Builds a true 3D diamond-ridged hexagonal fractal snowflake (radius ~0.46).
   * Every main spine and 60° side branch has a sharp 4-faced crystal bevel ridge.
   */
  private buildFacetedSnowflakeGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];

    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    };

    // Helper: adds a 3D double-ridged faceted crystal strut from p0 to p1
    const addCrystalBar = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      w0: number,
      w1: number,
      thick: number
    ) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1e-5) return;
      const nx = -dy / len;
      const ny = dx / len;

      // Base/tip left-right wings + front/back central crystal ridge peaks
      const bl = new THREE.Vector3(x0 + nx * w0, y0 + ny * w0, 0);
      const br = new THREE.Vector3(x0 - nx * w0, y0 - ny * w0, 0);
      const tl = new THREE.Vector3(x1 + nx * w1, y1 + ny * w1, 0);
      const tr = new THREE.Vector3(x1 - nx * w1, y1 - ny * w1, 0);

      const bf = new THREE.Vector3(x0, y0, thick);
      const bb = new THREE.Vector3(x0, y0, -thick);
      const tf = new THREE.Vector3(x1, y1, thick * 0.55);
      const tb = new THREE.Vector3(x1, y1, -thick * 0.55);
      // Tapered diamond needle spear tip extending slightly past p1
      const tipExt = Math.max(w1 * 1.9, 0.022);
      const tip = new THREE.Vector3(x1 + (dx / len) * tipExt, y1 + (dy / len) * tipExt, 0);

      // Front sloped faces
      pushTri(bf, bl, tl);
      pushTri(bf, tl, tf);
      pushTri(bf, tr, br);
      pushTri(bf, tf, tr);
      // Front spear tip
      pushTri(tf, tl, tip);
      pushTri(tf, tip, tr);

      // Back sloped faces
      pushTri(bb, tl, bl);
      pushTri(bb, tb, tl);
      pushTri(bb, br, tr);
      pushTri(bb, tr, tb);
      // Back spear tip
      pushTri(tb, tip, tl);
      pushTri(tb, tr, tip);
    };

    // 1. Center hexagonal faceted diamond core
    const hubR = 0.088;
    const hubZ = 0.052;
    const cFront = new THREE.Vector3(0, 0, hubZ);
    const cBack = new THREE.Vector3(0, 0, -hubZ);
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      const v0 = new THREE.Vector3(Math.cos(a0) * hubR, Math.sin(a0) * hubR, 0);
      const v1 = new THREE.Vector3(Math.cos(a1) * hubR, Math.sin(a1) * hubR, 0);
      pushTri(cFront, v0, v1);
      pushTri(cBack, v1, v0);
    }

    // 2. Six-fold symmetrical crystalline dendritic arms + inner hexagonal lattice
    const armLen = 0.45;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Primary sharp spine
      addCrystalBar(ca * 0.04, sa * 0.04, ca * armLen, sa * armLen, 0.021, 0.0085, 0.032);

      // Delicate inner hexagonal filigree ring connecting adjacent arms at r = 0.145
      const aNext = ((i + 1) / 6) * Math.PI * 2 + Math.PI / 6;
      addCrystalBar(
        ca * 0.145,
        sa * 0.145,
        Math.cos(aNext) * 0.145,
        Math.sin(aNext) * 0.145,
        0.0085,
        0.0085,
        0.015
      );

      // Three pairs of 60° dendritic side branches (golden decreasing proportions)
      const branchSpecs = [
        { pos: 0.175, len: 0.155, w0: 0.013, w1: 0.0055, thick: 0.020 },
        { pos: 0.275, len: 0.118, w0: 0.011, w1: 0.0045, thick: 0.017 },
        { pos: 0.362, len: 0.072, w0: 0.0085, w1: 0.0038, thick: 0.014 },
      ];

      for (const spec of branchSpecs) {
        const bx = ca * spec.pos;
        const by = sa * spec.pos;
        for (const side of [-1, 1]) {
          const ba = a + side * (Math.PI / 3);
          const ex = bx + Math.cos(ba) * spec.len;
          const ey = by + Math.sin(ba) * spec.len;
          addCrystalBar(bx, by, ex, ey, spec.w0, spec.w1, spec.thick);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Volume-preserving micro-elastic jelly squash & stretch (scaleY 0.65 -> 1.20 -> 1.0).
   */
  public setSquashStretch(scaleY: number, uniformScale = 1.0): void {
    const sy = Math.max(0.45, Math.min(1.5, scaleY));
    const sxz = 1.0 / Math.sqrt(sy);
    this.bodyPivot.scale.set(sxz * uniformScale, sy * uniformScale, sxz * uniformScale);
  }

  public triggerBurst(amount = 1.0): void {
    this.burstIntensity = Math.max(this.burstIntensity, amount);
  }

  public setOpacity(alpha: number): void {
    this.opacity = Math.max(0, Math.min(1, alpha));
    this.crystalMat.opacity = 0.96 * this.opacity;
    this.edgeMat.opacity = 0.62 * this.opacity;
    this.glintMat.uniforms.uOpacity.value = 0.85 * this.opacity;
    this.root.visible = this.opacity > 0.01;
  }

  public triggerIceSplash(x: number, z: number, color: THREE.Color): void {
    const slot = this.splashes.find((s) => !s.active) || this.splashes[0];
    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.68;
    slot.material.color.copy(color).lerp(new THREE.Color('#ffffff'), 0.65);
    slot.material.opacity = 0.95;

    const posAttr = slot.points.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const count = arr.length / 3;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const a = Math.random() * Math.PI * 2;
      const spread = 0.04 + Math.random() * 0.14;
      arr[i3] = x + Math.cos(a) * spread;
      arr[i3 + 1] = 0.04 + Math.random() * 0.05;
      arr[i3 + 2] = z + Math.sin(a) * spread;

      const radialSpeed = 0.95 + Math.random() * 1.95;
      slot.velocities[i3] = Math.cos(a) * radialSpeed;
      slot.velocities[i3 + 1] = 1.25 + Math.random() * 1.95;
      slot.velocities[i3 + 2] = Math.sin(a) * radialSpeed;
    }
    posAttr.needsUpdate = true;
    slot.points.visible = true;
  }

  public update(
    dt: number,
    elapsed: number,
    palette: PaletteColors,
    beatLow: number,
    camera: THREE.PerspectiveCamera
  ): void {
    this.burstIntensity = Math.max(0, this.burstIntensity - dt * 2.1);

    this.crystalMat.emissive.copy(palette.treeCore);
    this.crystalMat.emissiveIntensity = 0.42 + beatLow * 0.35 + this.burstIntensity * 1.6;
    this.edgeMat.color.copy(palette.treeCore).lerp(new THREE.Color('#ffffff'), 0.65);

    // Keep optical cross-glint facing camera cleanly
    const parentWorldQuat = new THREE.Quaternion();
    this.bodyPivot.getWorldQuaternion(parentWorldQuat);
    this.glintPlane.quaternion.copy(parentWorldQuat).invert().multiply(camera.quaternion);
    this.glintMat.uniforms.uTime.value = elapsed;
    this.glintMat.uniforms.uColor.value.copy(palette.treeCore);
    this.glintMat.uniforms.uBurst.value = this.burstIntensity + beatLow * 0.15;

    // Update micro-diamond ice splash bursts
    for (const s of this.splashes) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.lifetime) {
        s.active = false;
        s.points.visible = false;
        continue;
      }
      const posAttr = s.points.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const drag = Math.pow(0.32, dt);
      for (let i = 0; i < arr.length; i += 3) {
        s.velocities[i] *= drag;
        s.velocities[i + 1] = s.velocities[i + 1] * drag - 4.8 * dt;
        s.velocities[i + 2] *= drag;
        arr[i] += s.velocities[i] * dt;
        arr[i + 1] = Math.max(0.02, arr[i + 1] + s.velocities[i + 1] * dt);
        arr[i + 2] += s.velocities[i + 2] * dt;
      }
      posAttr.needsUpdate = true;
      s.material.opacity = Math.pow(1 - s.age / s.lifetime, 1.35);
    }
  }

  public initTextures(renderer: THREE.WebGLRenderer): void {
    const tex = this.splashes[0]?.material.map;
    if (tex) renderer.initTexture(tex);
  }

  public prepareWarmup(): () => void {
    const prev = this.splashes.map((s) => ({
      vis: s.points.visible,
      op: s.material.opacity,
      scale: s.points.scale.clone(),
    }));
    for (const s of this.splashes) {
      s.points.visible = true;
      s.material.opacity = 0.01;
      s.points.scale.setScalar(0.0001);
    }
    return () => {
      this.splashes.forEach((s, i) => {
        s.points.visible = prev[i].vis;
        s.material.opacity = prev[i].op;
        s.points.scale.copy(prev[i].scale);
      });
    };
  }

  public dispose(): void {
    this.crystalMesh.geometry.dispose();
    this.crystalMat.dispose();
    this.edgeLines.geometry.dispose();
    this.edgeMat.dispose();
    this.glintPlane.geometry.dispose();
    this.glintMat.dispose();
    this.hitMesh.geometry.dispose();
    for (const s of this.splashes) {
      s.points.geometry.dispose();
      s.material.dispose();
    }
  }
}
