import * as THREE from 'three';
import type { ThemePalette } from '../types/config';

export interface PaletteColors {
  bgTop: THREE.Color;
  bgHorizon: THREE.Color;
  fog: THREE.Color;
  treeCore: THREE.Color;
  treePrimary: THREE.Color;
  treeSecondary: THREE.Color;
  ribbonA: THREE.Color;
  ribbonB: THREE.Color;
  ornament: THREE.Color;
  auroraA: THREE.Color;
  auroraB: THREE.Color;
  auroraC: THREE.Color;
  lakeTint: THREE.Color;
  shockwave: THREE.Color;
  snowColor: THREE.Color;
  accent: THREE.Color;
  bloomStrength: number;
}

export function createPaletteColors(p: ThemePalette): PaletteColors {
  return {
    bgTop: new THREE.Color(p.bgTop),
    bgHorizon: new THREE.Color(p.bgHorizon),
    fog: new THREE.Color(p.fog),
    treeCore: new THREE.Color(p.treeCore),
    treePrimary: new THREE.Color(p.treePrimary),
    treeSecondary: new THREE.Color(p.treeSecondary),
    ribbonA: new THREE.Color(p.ribbonA),
    ribbonB: new THREE.Color(p.ribbonB),
    ornament: new THREE.Color(p.ornament),
    auroraA: new THREE.Color(p.auroraA),
    auroraB: new THREE.Color(p.auroraB),
    auroraC: new THREE.Color(p.auroraC),
    lakeTint: new THREE.Color(p.lakeTint),
    shockwave: new THREE.Color(p.shockwave),
    snowColor: new THREE.Color(p.snowColor),
    accent: new THREE.Color(p.accent),
    bloomStrength: p.bloomStrength,
  };
}

export function lerpPaletteColors(current: PaletteColors, target: PaletteColors, alpha: number): void {
  const k = Math.min(1, Math.max(0, alpha));
  current.bgTop.lerp(target.bgTop, k);
  current.bgHorizon.lerp(target.bgHorizon, k);
  current.fog.lerp(target.fog, k);
  current.treeCore.lerp(target.treeCore, k);
  current.treePrimary.lerp(target.treePrimary, k);
  current.treeSecondary.lerp(target.treeSecondary, k);
  current.ribbonA.lerp(target.ribbonA, k);
  current.ribbonB.lerp(target.ribbonB, k);
  current.ornament.lerp(target.ornament, k);
  current.auroraA.lerp(target.auroraA, k);
  current.auroraB.lerp(target.auroraB, k);
  current.auroraC.lerp(target.auroraC, k);
  current.lakeTint.lerp(target.lakeTint, k);
  current.shockwave.lerp(target.shockwave, k);
  current.snowColor.lerp(target.snowColor, k);
  current.accent.lerp(target.accent, k);
  current.bloomStrength += (target.bloomStrength - current.bloomStrength) * k;
}
