import './styles/main.css';
import type { ShardConfig } from './types/config';
import { applyPresetOverride, isPresetKey } from './presets';
import { AudioEngine } from './audio/audioEngine';
import { Experience } from './scene/Experience';
import { HudController } from './ui/hud';

async function loadTreeConfig(): Promise<ShardConfig | null> {
  try {
    const res = await fetch('/config.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = (await res.json()) as ShardConfig;
    if (!data || !Array.isArray(data.tracks) || data.tracks.length === 0) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root') as HTMLDivElement | null;
  if (!canvas || !hudRoot) return;

  const rawConfig = await loadTreeConfig();

  // Fallback to silent aurora night sky if /config.json is missing or invalid (never crash)
  if (!rawConfig) {
    new Experience(canvas, null, '', null);
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const presetParam = params.get('preset');
  const config = isPresetKey(presetParam)
    ? applyPresetOverride(rawConfig, presetParam)
    : rawConfig;

  document.title = config.signature
    ? `${config.signature} · 3D Particle Christmas Tree`
    : '3D Particle Christmas Tree · Interactive WebGL';

  const basePath = '';
  const audioEngine = new AudioEngine(basePath, config.tracks);

  let hud: HudController | null = null;
  let activeTrackIdx = 0;

  const experience = new Experience(canvas, config, basePath, audioEngine, {
    onModeChange: (mode) => {
      if (mode === 'nebula' || mode === 'tree') {
        hud?.setNebulaState(mode === 'nebula');
      }
    },
    onStartMusicFromIntro: () => {
      // Zero-latency Track 1 launch precisely at Bounce #2 liftoff (1.10s)
      audioEngine.startFromBeginning(0);
      hud?.setPlayingState(true);
    },
    onIntroBeatDrop: () => {
      // Keep supernova explosion 100% pure unobstructed cinema
    },
    onIntroComplete: () => {
      hud?.showChrome(true);
    },
    onTopStarTap: () => {
      hud?.showToast('极光流星雨已降临');
    },
    onPolaroidFocusChange: (focused, flipped) => {
      hud?.setPolaroidFocus(focused, flipped);
    },
  });

  const applyTrackVisuals = (index: number, runTypewriter: boolean): void => {
    const track = config.tracks[index];
    if (!track) return;
    activeTrackIdx = index;
    experience.applySkin(
      track.theme,
      track.snowParticleType ?? config.snowParticleType,
      Boolean(track.showMoon)
    );
    hud?.setActiveTrack(index, runTypewriter);
  };

  const selectTrack = (index: number): void => {
    const total = config.tracks.length;
    const next = ((index % total) + total) % total;
    applyTrackVisuals(next, true);
    audioEngine.switchTrack(next, 1.0);
    hud?.setPlayingState(true);
  };

  audioEngine.onAutoAdvance((nextIdx) => {
    selectTrack(nextIdx);
  });

  hud = new HudController(hudRoot, config, {
    onStartIntro: () => {
      audioEngine.unlockOnly();
      applyTrackVisuals(0, false);
      hud?.setPlayingState(false);
      experience.startIntroSequence();
    },
    onSelectTrack: (idx) => {
      selectTrack(idx);
    },
    onPrevTrack: () => {
      selectTrack(activeTrackIdx - 1);
    },
    onNextTrack: () => {
      selectTrack(activeTrackIdx + 1);
    },
    onTogglePlay: () => {
      const playing = audioEngine.togglePlayPause();
      hud?.setPlayingState(playing);
    },
    onReplayIntro: () => {
      hud?.setNebulaState(false);
      hud?.hideChromeForIntro();
      audioEngine.pauseAll();
      audioEngine.unlockOnly();
      applyTrackVisuals(0, false);
      hud?.setPlayingState(false);
      experience.startIntroSequence();
    },
    onToggleNebula: () => {
      const next = experience.getMode() !== 'nebula';
      experience.setNebulaMode(next);
      hud?.setNebulaState(next);
      if (next) {
        hud?.showToast('点击任意拍立得查看记忆');
      }
    },
    onUnfocusPolaroid: () => {
      experience.unfocusPolaroid();
    },
  });

  const syncEq = (): void => {
    hud?.updateEqualizer(audioEngine.getCachedBars());
    window.requestAnimationFrame(syncEq);
  };
  window.requestAnimationFrame(syncEq);

  if (import.meta.env.DEV) {
    const stageApi = (window as unknown as Record<string, Record<string, unknown>>).__WINTER_STAGE__;
    if (stageApi) {
      stageApi.selectTrack = (idx: number) => selectTrack(idx);
      stageApi.showSettled = () => {
        experience.jumpToSettledTree();
        hud?.hideStandby();
        hud?.showChrome(true);
        hud?.setPlayingState(true);
        experience.warmGalleryTextures();
      };
      stageApi.toggleNebula = (enabled: boolean) => {
        experience.setNebulaMode(enabled);
        hud?.setNebulaState(enabled);
      };
      stageApi.hideStandbyForAudit = () => {
        hud?.hideStandby();
        hud?.hideChromeForIntro();
      };
    }
  }
}

bootstrap();
