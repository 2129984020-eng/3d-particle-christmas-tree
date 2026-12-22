import * as THREE from 'three';
import type { PaletteColors } from '../utils/color';

const scriptVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Smooth left-to-right cursive reveal with luminous nib front & final author-suffix gleam
const scriptFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uMap;
uniform float uWriteProgress; // 0..1 across full text span [uStartU .. uEndU]
uniform float uStartU;
uniform float uEndU;
uniform float uSuffixStartU;
uniform float uSheenProgress; // 0..1 quick highlight sweep across author suffix upon finish
uniform float uOpacity;
uniform float uTime;
uniform vec3 uAccent;

void main() {
  if (uOpacity <= 0.004 || uWriteProgress <= 0.001) discard;

  vec4 tex = texture2D(uMap, vUv);
  if (tex.a <= 0.008) discard;

  // Map uWriteProgress to exact cursive pen-tip U coordinate
  float penU = mix(uStartU, uEndU, clamp(uWriteProgress, 0.0, 1.0));

  // Diagonal italic ink-stroke slant makes cursive reveal feel hand-written rather than box-wiped!
  float italicSlant = (vUv.y - 0.5) * 0.022;
  float edgeU = penU + italicSlant;

  float reveal = smoothstep(edgeU + 0.018, edgeU - 0.014, vUv.x);
  if (reveal <= 0.005) discard;

  // Luminous incandescent ink glow right at the moving writing tip
  float nibGlow = (uWriteProgress < 0.995)
    ? exp(-pow((vUv.x - edgeU) / 0.028, 2.0)) * 0.85
    : 0.0;

  // Crisp final silver-white gleam sweeping briskly across the author suffix upon completion
  float suffixSheen = 0.0;
  if (uSheenProgress > 0.001 && uSheenProgress < 0.999) {
    float sheenU = mix(uSuffixStartU - 0.02, uEndU + 0.03, uSheenProgress);
    suffixSheen = exp(-pow((vUv.x - sheenU) / 0.032, 2.0)) * smoothstep(uSuffixStartU - 0.03, uSuffixStartU + 0.01, vUv.x) * 1.15;
  }

  float breath = 0.94 + 0.06 * sin(uTime * 2.0);
  vec3 tint = mix(vec3(0.95, 0.98, 1.0), uAccent, 0.26);
  vec3 col = tex.rgb * tint + vec3(1.0) * (nibGlow + suffixSheen) * 0.85;

  float alpha = tex.a * reveal * uOpacity * breath;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

const nibGlintFragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uOpacity;

void main() {
  if (uOpacity <= 0.004) discard;
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  float edge = smoothstep(0.96, 0.35, r);
  float core = exp(-r * r * 68.0) * 1.5;
  float hRay = exp(-abs(p.y) * 38.0) * exp(-abs(p.x) * 3.8) * 0.85;
  float vRay = exp(-abs(p.x) * 38.0) * exp(-abs(p.y) * 4.5) * 0.72;
  float a = clamp((core + hRay + vRay) * edge * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.75) * 1.4, a);
}
`;

interface DustParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

/**
 * 3D Space Elevated Calligraphic Writer:
 *   - Floats cleanly in front of tree base tilted back 12° (golden upright-readable angle, never squashed)
 *   - Casts crisp real-time mirror reflection onto the pure black ice lake below
 *   - 2.2s continuous left-to-right cursive reveal with a moving 3D micro-diamond pen nib
 *     scattering fine falling stardust flecks, finishing with a crisp gleam across the author suffix
 */
export class CalligraphyWriter {
  public readonly group = new THREE.Group();

  private readonly planeMesh: THREE.Mesh;
  private readonly scriptMat: THREE.ShaderMaterial;
  private readonly penNibMesh: THREE.Mesh;
  private readonly penNibMat: THREE.ShaderMaterial;

  private readonly dustPoints: THREE.Points;
  private readonly dustMat: THREE.PointsMaterial;
  private readonly dustPool: DustParticle[] = [];
  private dustCursor = 0;

  private readonly planeW = 7.5;
  private readonly planeH = 1.28;

  private canvasTex: THREE.CanvasTexture | null = null;
  private signatureText = '';
  private startU = 0.08;
  private endU = 0.92;
  private suffixStartU = 0.72;

  private writingActive = false;
  private writeElapsed = 0;
  private readonly writeDuration = 2.2;
  private writeProgress = 0;
  private sheenProgress = 0;
  private opacity = 0;
  private targetOpacity = 0;
  private emitAccum = 0;

  constructor(signatureText: string, accentHex: string) {
    this.signatureText = signatureText;

    const { texture, startU, endU, suffixStartU } = this.renderCalligraphyTexture(signatureText, accentHex);
    this.canvasTex = texture;
    this.startU = startU;
    this.endU = endU;
    this.suffixStartU = suffixStartU;

    this.scriptMat = new THREE.ShaderMaterial({
      vertexShader: scriptVertexShader,
      fragmentShader: scriptFragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: texture },
        uWriteProgress: { value: 0 },
        uStartU: { value: this.startU },
        uEndU: { value: this.endU },
        uSuffixStartU: { value: this.suffixStartU },
        uSheenProgress: { value: 0 },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uAccent: { value: new THREE.Color(accentHex) },
      },
    });

    this.planeMesh = new THREE.Mesh(new THREE.PlaneGeometry(this.planeW, this.planeH), this.scriptMat);
    // 3D elevated upright space tilted back exactly 12° (-0.2094 rad) for golden readability + mirror reflection
    this.planeMesh.renderOrder = 6;
    this.group.add(this.planeMesh);

    // Micro-diamond luminous pen nib riding the active ink front
    this.penNibMat = new THREE.ShaderMaterial({
      vertexShader: scriptVertexShader,
      fragmentShader: nibGlintFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(accentHex) },
        uOpacity: { value: 0 },
      },
    });
    this.penNibMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), this.penNibMat);
    this.penNibMesh.visible = false;
    this.penNibMesh.renderOrder = 8;
    this.group.add(this.penNibMesh);

    // 180 fine stardust trail particles scattered behind the moving pen nib
    const maxDust = 180;
    const dustPos = new Float32Array(maxDust * 3);
    for (let i = 0; i < maxDust; i++) {
      this.dustPool.push({ x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0 });
      dustPos[i * 3 + 1] = -100;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dotTex = this.createSoftSparkTexture();
    this.dustMat = new THREE.PointsMaterial({
      color: new THREE.Color('#eef7ff'),
      map: dotTex,
      size: 0.085,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.dustPoints.renderOrder = 7;
    this.group.add(this.dustPoints);

    // Place floating cleanly above black ice well in front of tree base
    this.group.position.set(0, 0.94, 4.55);
    this.group.rotation.set(-0.2094, 0, 0, 'YXZ'); // Exactly 12° backward lean
    this.group.visible = false;
  }

  private createSoftSparkTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(225,245,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  private renderCalligraphyTexture(
    text: string,
    accentHex: string
  ): { texture: THREE.CanvasTexture; startU: number; endU: number; suffixStartU: number } {
    const canvas = document.createElement('canvas');
    canvas.width = 2240;
    canvas.height = 384;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const parts = text.split('·').map((s) => s.trim());
    const mainScript = parts[0] || text;
    const authorName = parts.length > 1 ? parts.slice(1).join(' · ') : '';

    // Unified couture calligraphy stroke weight & cohesive script family across main phrase + author signature!
    const mainFont = '400 132px "Great Vibes", "Cormorant Garamond", Georgia, serif';
    const dotFont = '400 84px "Cormorant Garamond", Georgia, serif';
    const authorFont = '400 116px "Great Vibes", "Cormorant Garamond", Georgia, serif';

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    ctx.font = mainFont;
    const mainWidth = ctx.measureText(mainScript).width;
    ctx.font = dotFont;
    const dotText = authorName ? ' · ' : '';
    const dotWidth = authorName ? ctx.measureText(dotText).width : 0;
    ctx.font = authorFont;
    const authorWidth = authorName ? ctx.measureText(authorName).width : 0;

    const totalW = mainWidth + dotWidth + authorWidth;
    const startX = (canvas.width - totalW) * 0.5;
    const baseY = canvas.height * 0.52;

    const drawAll = (fillMain: string, fillAuthor: string) => {
      let curX = startX;
      ctx.fillStyle = fillMain;
      ctx.font = mainFont;
      ctx.fillText(mainScript, curX, baseY);
      curX += mainWidth;

      if (authorName) {
        ctx.fillStyle = fillAuthor;
        ctx.font = dotFont;
        ctx.fillText(dotText, curX, baseY - 2);
        curX += dotWidth;

        ctx.font = authorFont;
        ctx.fillText(authorName, curX, baseY + 3);
      }
    };

    // 1. Soft icy halo layer
    ctx.save();
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 24;
    drawAll('rgba(232, 245, 255, 0.92)', 'rgba(232, 245, 255, 0.90)');
    ctx.restore();

    // 2. Razor-crisp bright calligraphic ink core (cohesive unbroken handwritten flow)
    ctx.save();
    ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
    ctx.shadowBlur = 6;
    drawAll('#ffffff', 'rgba(248, 252, 255, 0.98)');
    ctx.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;

    return {
      texture,
      startU: Math.max(0.02, (startX - 24) / canvas.width),
      endU: Math.min(0.98, (startX + totalW + 24) / canvas.width),
      suffixStartU: Math.min(0.95, (startX + mainWidth + dotWidth * 0.4) / canvas.width),
    };
  }

  public refreshFont(accentHex: string): void {
    const prev = this.canvasTex;
    const { texture, startU, endU, suffixStartU } = this.renderCalligraphyTexture(this.signatureText, accentHex);
    this.canvasTex = texture;
    this.startU = startU;
    this.endU = endU;
    this.suffixStartU = suffixStartU;
    this.scriptMat.uniforms.uMap.value = texture;
    this.scriptMat.uniforms.uStartU.value = startU;
    this.scriptMat.uniforms.uEndU.value = endU;
    this.scriptMat.uniforms.uSuffixStartU.value = suffixStartU;
    prev?.dispose();
  }

  public resetHidden(): void {
    this.writingActive = false;
    this.writeElapsed = 0;
    this.writeProgress = 0;
    this.sheenProgress = 0;
    this.opacity = 0;
    this.targetOpacity = 0;
    this.scriptMat.uniforms.uWriteProgress.value = 0;
    this.scriptMat.uniforms.uOpacity.value = 0;
    this.penNibMesh.visible = false;
    this.group.visible = false;
  }

  public startWriting(): void {
    this.writingActive = true;
    this.writeElapsed = 0;
    this.writeProgress = 0;
    this.sheenProgress = 0;
    this.opacity = 1;
    this.targetOpacity = 1;
    this.group.visible = true;
  }

  public showCompletedImmediate(): void {
    this.writingActive = false;
    this.writeElapsed = this.writeDuration + 1.0;
    this.writeProgress = 1.0;
    this.sheenProgress = 1.0;
    this.opacity = 1.0;
    this.targetOpacity = 1.0;
    this.scriptMat.uniforms.uWriteProgress.value = 1.0;
    this.scriptMat.uniforms.uSheenProgress.value = 1.0;
    this.scriptMat.uniforms.uOpacity.value = 1.0;
    this.penNibMesh.visible = false;
    this.group.visible = true;
  }

  public setTargetOpacity(op: number): void {
    this.targetOpacity = Math.max(0, Math.min(1, op));
  }

  private emitDust(localX: number, localY: number): void {
    const p = this.dustPool[this.dustCursor];
    this.dustCursor = (this.dustCursor + 1) % this.dustPool.length;
    p.x = localX + (Math.random() - 0.5) * 0.06;
    p.y = localY + (Math.random() - 0.5) * 0.08;
    p.z = 0.03 + (Math.random() - 0.5) * 0.05;
    p.vx = -(0.15 + Math.random() * 0.35);
    p.vy = -0.18 + (Math.random() - 0.5) * 0.32;
    p.vz = (Math.random() - 0.5) * 0.14;
    p.life = 0;
    p.maxLife = 0.55 + Math.random() * 0.45;
  }

  public update(dt: number, elapsed: number, palette: PaletteColors, cameraPos: THREE.Vector3): void {
    this.opacity += (this.targetOpacity - this.opacity) * Math.min(1, dt * 4.0);

    // Smooth yaw around tree base toward camera horizontally while maintaining exact 12° back tilt!
    const camYaw = Math.atan2(cameraPos.x, cameraPos.z);
    const radius = 4.55;
    this.group.position.set(
      Math.sin(camYaw) * radius,
      0.94 + Math.sin(elapsed * 1.4) * 0.018,
      Math.cos(camYaw) * radius
    );
    this.group.rotation.set(-0.2094, camYaw, 0, 'YXZ'); // 12° golden elevation angle

    if (this.writingActive) {
      this.writeElapsed += dt;
      // Smooth cursive pacing: steady fluid writing for main phrase (0->0.74), brisk flourish for suffix
      const rawP = Math.min(1, this.writeElapsed / this.writeDuration);
      this.writeProgress = rawP < 0.78
        ? rawP * 0.94
        : 0.733 + (1 - Math.pow(1 - (rawP - 0.78) / 0.22, 1.8)) * 0.267;

      const curU = THREE.MathUtils.lerp(this.startU, this.endU, this.writeProgress);
      const localX = (curU - 0.5) * this.planeW;
      const localY = Math.sin(curU * 38.0) * 0.14 + Math.cos(curU * 19.0) * 0.06;

      this.penNibMesh.position.set(localX, localY, 0.04);
      const nibFade = this.writeProgress < 0.96 ? 1.0 : Math.max(0, 1 - (this.writeProgress - 0.96) / 0.04);
      this.penNibMat.uniforms.uOpacity.value = nibFade * this.opacity;
      this.penNibMat.uniforms.uColor.value.copy(palette.accent);
      this.penNibMesh.visible = nibFade > 0.02;

      // Scatter fine stardust trail behind pen nib
      if (this.writeProgress < 0.98) {
        this.emitAccum += dt * 78;
        while (this.emitAccum >= 1) {
          this.emitDust(localX, localY);
          this.emitAccum -= 1;
        }
      }

      // Final crisp gleam across author suffix once main stroke finishes
      if (this.writeElapsed >= this.writeDuration * 0.92) {
        const sheenT = (this.writeElapsed - this.writeDuration * 0.92) / 0.55;
        this.sheenProgress = Math.min(1, Math.max(0, sheenT));
        if (sheenT >= 1.15) {
          this.writingActive = false;
          this.penNibMesh.visible = false;
        }
      }
    } else {
      this.penNibMesh.visible = false;
    }

    // Update falling pen-nib stardust flecks
    const posAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    let anyDustAlive = false;
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i];
      if (p.maxLife <= 0 || p.life >= p.maxLife) {
        arr[i * 3 + 1] = -100;
        continue;
      }
      anyDustAlive = true;
      p.life += dt;
      p.vy -= 0.45 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    }
    posAttr.needsUpdate = true;
    this.dustPoints.visible = anyDustAlive;
    this.dustMat.color.copy(palette.accent).lerp(new THREE.Color('#ffffff'), 0.65);

    this.scriptMat.uniforms.uTime.value = elapsed;
    this.scriptMat.uniforms.uWriteProgress.value = this.writeProgress;
    this.scriptMat.uniforms.uSheenProgress.value = this.sheenProgress;
    this.scriptMat.uniforms.uOpacity.value = this.opacity;
    this.scriptMat.uniforms.uAccent.value.copy(palette.accent);
    this.group.visible = this.opacity > 0.005 || anyDustAlive;
  }

  public initTextures(renderer: THREE.WebGLRenderer): void {
    if (this.canvasTex) renderer.initTexture(this.canvasTex);
    if (this.dustMat.map) renderer.initTexture(this.dustMat.map);
  }

  public prepareWarmup(): () => void {
    const prevGroupVis = this.group.visible;
    const prevGroupScale = this.group.scale.clone();
    const prevNibVis = this.penNibMesh.visible;
    const prevDustVis = this.dustPoints.visible;
    const prevWriteP = this.scriptMat.uniforms.uWriteProgress.value;
    const prevOp = this.scriptMat.uniforms.uOpacity.value;
    const prevNibOp = this.penNibMat.uniforms.uOpacity.value;

    this.group.visible = true;
    this.group.scale.setScalar(0.0001);
    this.penNibMesh.visible = true;
    this.dustPoints.visible = true;
    this.scriptMat.uniforms.uWriteProgress.value = 0.5;
    this.scriptMat.uniforms.uOpacity.value = 0.05;
    this.penNibMat.uniforms.uOpacity.value = 0.05;

    return () => {
      this.group.visible = prevGroupVis;
      this.group.scale.copy(prevGroupScale);
      this.penNibMesh.visible = prevNibVis;
      this.dustPoints.visible = prevDustVis;
      this.scriptMat.uniforms.uWriteProgress.value = prevWriteP;
      this.scriptMat.uniforms.uOpacity.value = prevOp;
      this.penNibMat.uniforms.uOpacity.value = prevNibOp;
    };
  }

  public dispose(): void {
    this.canvasTex?.dispose();
    this.planeMesh.geometry.dispose();
    this.scriptMat.dispose();
    this.penNibMesh.geometry.dispose();
    this.penNibMat.dispose();
    this.dustPoints.geometry.dispose();
    this.dustMat.dispose();
  }
}
