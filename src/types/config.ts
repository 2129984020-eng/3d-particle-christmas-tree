export type TreeShapeType = 'classic_cone' | 'double_helix' | 'crystal_pine';
export type TopStarStyle = 'five_point_flare' | 'crescent_moon' | 'crystal_halo';
export type SnowParticleType = 'fine_snow' | 'firefly_bokeh' | 'sakura_dust';

export interface ThemePalette {
  bgTop: string;
  bgHorizon: string;
  fog: string;
  treeCore: string;
  treePrimary: string;
  treeSecondary: string;
  ribbonA: string;
  ribbonB: string;
  ornament: string;
  auroraA: string;
  auroraB: string;
  auroraC: string;
  lakeTint: string;
  shockwave: string;
  snowColor: string;
  accent: string;
  bloomStrength: number;
}

export interface TrackConfig {
  id: string;
  title: string;
  artist: string;
  src: string;
  duration: number;
  skinId: string;
  skinLabel: string;
  snowParticleType?: SnowParticleType;
  showMoon?: boolean;
  theme: ThemePalette;
  codePoem: string[];
}

export interface GalleryItem {
  id: string;
  src: string;
  width: number;
  height: number;
  cropY?: number;
  date: string;
  caption: string;
  note: string;
}

export interface IntroConfig {
  beatDropMs: number;
  teardropEndMs: number;
  bulletTimeStartMs: number;
  impactHoldMs: number;
  chromaBurstMs: number;
}

export interface ShardConfig {
  version: number;
  id: string;
  signature: string;
  subtitle?: string;
  treeShape: TreeShapeType;
  topStarStyle: TopStarStyle;
  snowParticleType: SnowParticleType;
  intro: IntroConfig;
  tracks: TrackConfig[];
  gallery: {
    enabled: boolean;
    items: GalleryItem[];
  };
}

export type DeviceTier = 'desktop' | 'mobile';

export interface QualityProfile {
  tier: DeviceTier;
  isPortrait: boolean;
  isWeChat: boolean;
  maxDpr: number;
  treeParticles: number;
  snowParticles: number;
  reflectionScale: number;
  bloomEnabled: boolean;
  bloomScale: number;
  ornamentCount: number;
}

export type ExperienceMode = 'silent_root' | 'standby' | 'intro' | 'tree' | 'nebula';

export const DEFAULT_SILENT_PALETTE: ThemePalette = {
  bgTop: '#03060d',
  bgHorizon: '#071426',
  fog: '#060e1c',
  treeCore: '#dff4ff',
  treePrimary: '#7bc8ff',
  treeSecondary: '#b8e6ff',
  ribbonA: '#9dd4ff',
  ribbonB: '#f2fbff',
  ornament: '#c9eeff',
  auroraA: '#2dd4bf',
  auroraB: '#6d66e8',
  auroraC: '#38bdf8',
  lakeTint: '#081424',
  shockwave: '#9ae6ff',
  snowColor: '#e2f3ff',
  accent: '#9ad8ff',
  bloomStrength: 0.48,
};
