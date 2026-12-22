import type { DeviceTier, QualityProfile } from '../types/config';

export function detectQualityProfile(): QualityProfile {
  const ua = navigator.userAgent || '';
  const isWeChat = /MicroMessenger/i.test(ua);
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|MicroMessenger/i.test(ua);
  const isNarrow = window.innerWidth <= 860;
  const isPortrait = window.innerHeight > window.innerWidth;
  const tier: DeviceTier = isMobileUa || isNarrow ? 'mobile' : 'desktop';

  if (tier === 'mobile') {
    return {
      tier,
      isPortrait,
      isWeChat,
      maxDpr: Math.min(window.devicePixelRatio || 1, 1.5),
      treeParticles: isWeChat ? 21000 : 24000,
      snowParticles: 1100,
      reflectionScale: 0.42,
      bloomEnabled: true,
      bloomScale: 0.45,
      ornamentCount: 14,
    };
  }

  return {
    tier,
    isPortrait,
    isWeChat: false,
    maxDpr: Math.min(window.devicePixelRatio || 1, 1.75),
    treeParticles: 52000,
    snowParticles: 2800,
    reflectionScale: 0.62,
    bloomEnabled: true,
    bloomScale: 0.58,
    ornamentCount: 18,
  };
}

/**
 * Lightweight adaptive FPS governor: watches rolling frame times and smoothly
 * reduces pixel ratio / reflection cost if sustained FPS drops below target,
 * keeping mobile devices cool and desktop locked near 60fps.
 */
export class PerformanceGovernor {
  private samples: number[] = [];
  private maxSamples = 45;
  private downgradeStage = 0;
  private lastAdjustAt = 0;
  public currentFps = 60;

  constructor(private readonly onAdjust: (stage: number) => void) {}

  public recordFrame(dtSeconds: number, nowMs: number): void {
    if (dtSeconds <= 0 || dtSeconds > 0.5) return;
    this.samples.push(dtSeconds);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    if (this.samples.length < 24) return;

    const avgDt = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.currentFps = Math.round(1 / Math.max(avgDt, 0.001));

    if (nowMs - this.lastAdjustAt < 3200) return;

    if (this.currentFps < 44 && this.downgradeStage < 2) {
      this.downgradeStage += 1;
      this.lastAdjustAt = nowMs;
      this.samples.length = 0;
      this.onAdjust(this.downgradeStage);
    }
  }

  public getStage(): number {
    return this.downgradeStage;
  }
}
