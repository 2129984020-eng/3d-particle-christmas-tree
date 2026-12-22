import * as THREE from 'three';
import type { GalleryItem } from '../types/config';
import type { PaletteColors } from '../utils/color';
import { createPolaroidBackTexture, createPolaroidFrontTexture } from '../utils/textures';

interface PolaroidCard {
  index: number;
  item: GalleryItem;
  pivot: THREE.Group;
  cardMesh: THREE.Mesh;
  edgeFrame: THREE.LineSegments;
  materials: THREE.Material[];
  cardWidth: number;
  cardHeight: number;
  orbitAngle: number;
  orbitRadius: number;
  orbitY: number;
  tiltZ: number;
  phase: number;
  isLandscape: boolean;
  // Spring flip state (0 = front photo, Math.PI = reverse note)
  flipAngle: number;
  flipVelocity: number;
  flipTarget: number;
  // Smooth hover scale
  hoverScale: number;
}

export class PolaroidGallery {
  public readonly group = new THREE.Group();
  public readonly hitMeshes: THREE.Object3D[] = [];

  private readonly cards: PolaroidCard[] = [];
  private readonly pendingUploadQueue: Array<{ card: PolaroidCard; img: HTMLImageElement }> = [];
  private loaded = false;
  private active = false;
  private unfoldProgress = 0; // 0 = retracted inside tree, 1 = orbiting nebula ring
  private orbitPhase = 0;

  private focusedIndex: number | null = null;
  private hoveredIndex: number | null = null;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly flipQuat = new THREE.Quaternion();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly basePath: string,
    private readonly items: GalleryItem[],
    private readonly isPortrait: boolean,
    private readonly accentHex: string
  ) {
    this.buildPlaceholderCards();
  }

  private buildPlaceholderCards(): void {
    const count = this.items.length;
    if (count === 0) return;

    const ringRadius = this.isPortrait ? 5.6 : 6.4;

    this.items.forEach((item, idx) => {
      const isLandscape = item.width > item.height * 1.15;
      const w = isLandscape ? 2.16 : 1.66;
      const h = isLandscape ? 1.82 : 2.06;
      const depth = 0.036;

      const geo = new THREE.BoxGeometry(w, h, depth);
      const edgeMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#dce2ea'),
        emissive: new THREE.Color('#9aa6b8'),
        emissiveIntensity: 0.26,
        roughness: 0.42,
        metalness: 0.08,
        transparent: true,
        opacity: 1,
      });

      const backTex = createPolaroidBackTexture(
        item.caption,
        item.note,
        item.date,
        this.accentHex,
        isLandscape
      );

      // Pure #ffffff unlit BasicMaterial ensures 100% original color accuracy on both sides!
      const frontMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#ffffff'),
        transparent: true,
        opacity: 1,
      });
      const backMat = new THREE.MeshBasicMaterial({
        map: backTex,
        color: new THREE.Color('#ffffff'),
        transparent: true,
        opacity: 1,
      });

      // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z (back)
      const mats: THREE.Material[] = [edgeMat, edgeMat, edgeMat, edgeMat, frontMat, backMat];
      const mesh = new THREE.Mesh(geo, mats);
      mesh.userData = { interactive: 'polaroid', polaroidIndex: idx };
      mesh.renderOrder = 6;

      // Delicate 1px specular border around the Polaroid (W-006 signature frame feel)
      const edgesGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w + 0.04, h + 0.04));
      const edgesMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(this.accentHex),
        transparent: true,
        opacity: 0.25,
      });
      const edgeFrame = new THREE.LineSegments(edgesGeo, edgesMat);
      edgeFrame.position.z = depth * 0.5 + 0.004;
      mesh.add(edgeFrame);

      const pivot = new THREE.Group();
      pivot.add(mesh);
      pivot.scale.setScalar(0.001);
      pivot.visible = false;
      this.group.add(pivot);
      this.hitMeshes.push(mesh);

      const orbitAngle = (idx / count) * Math.PI * 2;
      const waveY = 3.25 + Math.sin(orbitAngle * 2.0 + 0.5) * 0.68 + ((idx % 2) * 0.24 - 0.12);

      this.cards.push({
        index: idx,
        item,
        pivot,
        cardMesh: mesh,
        edgeFrame,
        materials: mats,
        cardWidth: w,
        cardHeight: h,
        orbitAngle,
        orbitRadius: ringRadius + ((idx % 3) - 1) * 0.35,
        orbitY: waveY,
        tiltZ: ((idx % 2 === 0 ? 1 : -1) * (0.045 + (idx % 3) * 0.018)),
        phase: idx * 1.17,
        isLandscape,
        flipAngle: 0,
        flipVelocity: 0,
        flipTarget: 0,
        hoverScale: 1,
      });
    });
  }

  public initTextures(renderer: THREE.WebGLRenderer): void {
    for (const card of this.cards) {
      const frontTex = (card.materials[4] as THREE.MeshBasicMaterial).map;
      const backTex = (card.materials[5] as THREE.MeshBasicMaterial).map;
      if (frontTex) renderer.initTexture(frontTex);
      if (backTex) renderer.initTexture(backTex);
    }
  }

  public prepareWarmup(): () => void {
    const prev = this.cards.map((c) => ({
      vis: c.pivot.visible,
      scale: c.pivot.scale.clone(),
      ops: c.materials.map((m) => m.opacity),
    }));
    for (const c of this.cards) {
      c.pivot.visible = true;
      c.pivot.scale.setScalar(0.0001);
      for (const m of c.materials) m.opacity = 0.05;
    }
    return () => {
      this.cards.forEach((c, i) => {
        c.pivot.visible = prev[i].vis;
        c.pivot.scale.copy(prev[i].scale);
        c.materials.forEach((m, j) => {
          m.opacity = prev[i].ops[j];
        });
      });
    };
  }

  public ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;

    this.cards.forEach((card) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        // Queue for staggered 1-per-frame canvas draw + GPU initTexture upload to eliminate frame spikes
        this.pendingUploadQueue.push({ card, img });
      };
      img.src = `${this.basePath}/${card.item.src}`.replace(/\/+/g, '/');
    });
  }

  /**
   * Uploads at most 1 decoded Polaroid front texture per frame and calls renderer.initTexture()
   * immediately so switching to Nebula/Photo mode has zero upload stutter.
   * Skipped during the critical beat-drop explosion window.
   */
  public processPendingUploads(renderer: THREE.WebGLRenderer, allowUpload = true): void {
    if (!allowUpload || this.pendingUploadQueue.length === 0) return;
    const next = this.pendingUploadQueue.shift();
    if (!next) return;

    const { card, img } = next;
    const frontTex = createPolaroidFrontTexture(
      img,
      card.item.caption,
      card.item.date,
      card.item.cropY ?? 0.44,
      card.isLandscape
    );
    const frontMat = card.materials[4] as THREE.MeshBasicMaterial;
    frontMat.map?.dispose();
    frontMat.map = frontTex;
    frontMat.color.set('#ffffff');
    frontMat.needsUpdate = true;
    renderer.initTexture(frontTex);
  }

  public setActive(enabled: boolean): void {
    this.active = enabled;
    if (enabled) {
      this.ensureLoaded();
    } else {
      this.unfocusCard();
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public getFocusedIndex(): number | null {
    return this.focusedIndex;
  }

  public getFocusedItem(): GalleryItem | null {
    if (this.focusedIndex === null) return null;
    return this.cards[this.focusedIndex]?.item ?? null;
  }

  public isFocusedFlipped(): boolean {
    if (this.focusedIndex === null) return false;
    return (this.cards[this.focusedIndex]?.flipTarget ?? 0) > Math.PI * 0.5;
  }

  public setHoveredIndex(idx: number | null): void {
    this.hoveredIndex = idx;
  }

  /**
   * Click behavior:
   * - Clicking an orbiting card smoothly flies it directly in front of the camera.
   * - Clicking the already-focused card triggers a spring 180° flip to reveal the personal note!
   */
  public handleCardClick(index: number): 'focused' | 'flipped' | 'unflipped' {
    const card = this.cards[index];
    if (!card) return 'focused';

    if (this.focusedIndex === index) {
      const willFlip = card.flipTarget < Math.PI * 0.5;
      card.flipTarget = willFlip ? Math.PI : 0;
      return willFlip ? 'flipped' : 'unflipped';
    }

    // Return any previously focused card softly to front-facing
    if (this.focusedIndex !== null) {
      const prev = this.cards[this.focusedIndex];
      if (prev) prev.flipTarget = 0;
    }

    this.focusedIndex = index;
    card.flipTarget = 0;
    return 'focused';
  }

  public unfocusCard(): boolean {
    if (this.focusedIndex === null) return false;
    const card = this.cards[this.focusedIndex];
    if (card) card.flipTarget = 0;
    this.focusedIndex = null;
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    palette: PaletteColors
  ): void {
    const targetUnfold = this.active ? 1.0 : 0.0;
    this.unfoldProgress += (targetUnfold - this.unfoldProgress) * Math.min(1, dt * 3.1);

    if (this.unfoldProgress < 0.008 && !this.active) {
      for (const c of this.cards) {
        c.pivot.visible = false;
      }
      return;
    }

    // Slow dignified orbit when browsing ring; freeze orbit while reading a focused card
    if (this.focusedIndex === null) {
      this.orbitPhase += dt * 0.14;
    }

    camera.getWorldDirection(this.tmpForward);
    this.tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const focusDist = this.isPortrait ? 5.15 : 4.15;

    for (const card of this.cards) {
      card.pivot.visible = true;
      const isFocused = this.focusedIndex === card.index;
      const isHovered = this.hoveredIndex === card.index;

      // Critically-damped spring physics for crisp 180° card flip!
      const stiffness = 135;
      const damping = 16.5;
      const force = (card.flipTarget - card.flipAngle) * stiffness;
      card.flipVelocity += (force - card.flipVelocity * damping) * dt;
      card.flipAngle += card.flipVelocity * dt;

      if (isFocused) {
        // Dynamically compute exact visible viewport width/height at focusDist so
        // BOTH landscape and portrait Polaroids have generous luxury margins on 390px mobile & desktop!
        const vFovRad = THREE.MathUtils.degToRad(camera.fov);
        const visH = 2 * Math.tan(vFovRad * 0.5) * focusDist;
        const visW = visH * camera.aspect;
        const maxScaleW = (visW * (this.isPortrait ? 0.78 : 0.44)) / card.cardWidth;
        const maxScaleH = (visH * (this.isPortrait ? 0.54 : 0.62)) / card.cardHeight;
        const focusedScale = Math.min(1.16, maxScaleW, maxScaleH);

        this.tmpPos
          .copy(camera.position)
          .addScaledVector(this.tmpForward, focusDist)
          .addScaledVector(this.tmpUp, this.isPortrait ? 0.14 : 0.16);

        card.pivot.position.lerp(this.tmpPos, Math.min(1, dt * 7.2));

        this.tmpQuat.copy(camera.quaternion);
        this.flipQuat.setFromAxisAngle(this.yAxis, card.flipAngle);
        this.tmpQuat.multiply(this.flipQuat);
        card.pivot.quaternion.slerp(this.tmpQuat, Math.min(1, dt * 8.5));

        card.pivot.scale.lerp(new THREE.Vector3(focusedScale, focusedScale, focusedScale), Math.min(1, dt * 7.5));
      } else {
        // Orbiting ring position radiating out from tree spine during unfold
        const ang = card.orbitAngle + this.orbitPhase;
        const r = card.orbitRadius * this.unfoldProgress * (this.focusedIndex !== null ? 1.14 : 1.0);
        const bob = Math.sin(elapsed * 1.1 + card.phase) * 0.14 * this.unfoldProgress;
        const y = THREE.MathUtils.lerp(3.2, card.orbitY + bob, this.unfoldProgress);

        this.tmpPos.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
        card.pivot.position.lerp(this.tmpPos, Math.min(1, dt * 5.2));

        // Gently face outward from ring center (with subtle natural tilt)
        this.tmpMat.lookAt(
          new THREE.Vector3(Math.cos(ang) * (r + 1), y, Math.sin(ang) * (r + 1)),
          card.pivot.position,
          THREE.Object3D.DEFAULT_UP
        );
        this.tmpQuat.setFromRotationMatrix(this.tmpMat);
        // Apply residual flip settle + subtle editorial tilt
        const tiltQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, card.flipAngle, card.tiltZ));
        this.tmpQuat.multiply(tiltQ);
        card.pivot.quaternion.slerp(this.tmpQuat, Math.min(1, dt * 6.0));

        const targetHover = isHovered ? 1.09 : 1.0;
        card.hoverScale += (targetHover - card.hoverScale) * Math.min(1, dt * 9.0);
        const s = Math.max(0.001, this.unfoldProgress * card.hoverScale * (this.focusedIndex !== null ? 0.86 : 1.0));
        card.pivot.scale.lerp(new THREE.Vector3(s, s, s), Math.min(1, dt * 7.0));
      }

      // Soft depth opacity dim on non-focused cards when inspecting one Polaroid
      const targetOpacity =
        this.unfoldProgress * (this.focusedIndex !== null && !isFocused ? 0.34 : 1.0);
      for (const m of card.materials) {
        m.opacity += (targetOpacity - m.opacity) * Math.min(1, dt * 6.5);
      }

      const lineMat = card.edgeFrame.material as THREE.LineBasicMaterial;
      lineMat.color.copy(palette.accent);
      const targetGlow = isFocused ? 0.65 : isHovered ? 0.55 : 0.18;
      lineMat.opacity += (targetGlow * this.unfoldProgress - lineMat.opacity) * Math.min(1, dt * 7.0);
    }
  }

  public dispose(): void {
    for (const c of this.cards) {
      c.cardMesh.geometry.dispose();
      c.edgeFrame.geometry.dispose();
      (c.edgeFrame.material as THREE.Material).dispose();
      for (const m of c.materials) {
        (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      }
    }
  }
}
