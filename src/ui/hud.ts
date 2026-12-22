import type { ShardConfig, TrackConfig } from '../types/config';

export interface HudCallbacks {
  onStartIntro: () => void;
  onSelectTrack: (index: number) => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onTogglePlay: () => void;
  onReplayIntro: () => void;
  onToggleNebula: () => void;
  onUnfocusPolaroid: () => void;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly standbyOverlay: HTMLElement;
  private readonly chromeLayer: HTMLElement;
  private readonly topControls: HTMLElement;
  private readonly poemPanel: HTMLElement;
  private readonly poemBody: HTMLElement;
  private readonly capsuleWrap: HTMLElement;
  private readonly capsuleBtnTitle: HTMLElement;
  private readonly capsuleSkinTag: HTMLElement;
  private readonly playToggleBtn: HTMLButtonElement;
  private readonly drawerEl: HTMLElement;
  private readonly eqBars: HTMLElement[] = [];
  private readonly nebulaBtn: HTMLButtonElement;
  private readonly poemToggleBtn: HTMLButtonElement;
  private readonly restoreUiBtn: HTMLButtonElement;
  private readonly hintToast: HTMLElement;
  private readonly polaroidBar: HTMLElement;
  private readonly polaroidHintText: HTMLElement;

  private activeTrackIndex = 0;
  private isPlaying = false;
  private isDrawerOpen = false;
  private isPoemVisible = true;
  private isUiHidden = false;
  private isNebulaMode = false;

  private idleTimer: number | null = null;
  private toastTimer: number | null = null;
  private typewriterTimer: number | null = null;

  constructor(
    hudRoot: HTMLElement,
    private readonly config: ShardConfig,
    private readonly callbacks: HudCallbacks
  ) {
    this.root = hudRoot;
    this.root.innerHTML = '';

    // 1. De-plastified Fullscreen Standby Trigger (ZERO circles, ZERO blurred button, ZERO "TOUCH TO AWAKEN")
    this.standbyOverlay = document.createElement('div');
    this.standbyOverlay.className = 'standby-overlay';
    this.standbyOverlay.setAttribute('role', 'button');
    this.standbyOverlay.setAttribute('tabindex', '0');
    this.standbyOverlay.setAttribute('aria-label', 'Tap anywhere to begin');
    this.standbyOverlay.innerHTML = `
      <span class="standby-whisper">Tap anywhere</span>
    `;
    const triggerStart = () => {
      if (this.standbyOverlay.classList.contains('is-hidden')) return;
      this.hideStandby();
      this.callbacks.onStartIntro();
    };
    this.standbyOverlay.addEventListener('click', triggerStart);
    this.standbyOverlay.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerStart();
      }
    });
    this.root.appendChild(this.standbyOverlay);

    // 2. Main Post-Intro Minimal Chrome Layer
    this.chromeLayer = document.createElement('div');
    this.chromeLayer.className = 'hud-chrome is-hidden';

    // Top-right restrained 11px capsule controls (W-006 Active Theory shell)
    this.topControls = document.createElement('div');
    this.topControls.className = 'top-controls';
    this.topControls.innerHTML = `
      <button class="hud-pill" data-action="nebula" type="button" title="切换星云画廊 / 聚树">
        <span class="pill-dot"></span>
        <span class="pill-text">星云</span>
      </button>
      <button class="hud-pill" data-action="replay" type="button" title="重播 4 秒开场卡点">
        <span class="pill-text">重播</span>
      </button>
      <button class="hud-pill is-active" data-action="poem" type="button" title="显隐左侧代码诗">
        <span class="pill-text">诗笺</span>
      </button>
      <button class="hud-pill hud-pill--icon" data-action="hide-ui" type="button" title="隐藏全部 UI" aria-label="隐藏全部 UI">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6">
          <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"/>
          <circle cx="12" cy="12" r="3"/>
        </svg>
      </button>
    `;

    this.nebulaBtn = this.topControls.querySelector('[data-action="nebula"]') as HTMLButtonElement;
    this.poemToggleBtn = this.topControls.querySelector('[data-action="poem"]') as HTMLButtonElement;

    this.nebulaBtn.addEventListener('click', () => {
      this.bumpActivity();
      this.callbacks.onToggleNebula();
    });
    this.topControls.querySelector('[data-action="replay"]')?.addEventListener('click', () => {
      this.bumpActivity();
      this.closeDrawer();
      this.callbacks.onReplayIntro();
    });
    this.poemToggleBtn.addEventListener('click', () => {
      this.bumpActivity();
      this.setPoemVisible(!this.isPoemVisible);
    });
    this.topControls.querySelector('[data-action="hide-ui"]')?.addEventListener('click', () => {
      this.setUiHidden(true);
    });

    // If gallery disabled in config, hide nebula pill gracefully
    if (!this.config.gallery?.enabled) {
      this.nebulaBtn.style.display = 'none';
    }

    this.chromeLayer.appendChild(this.topControls);

    // 3. Left Translucent Code Poem Typewriter
    this.poemPanel = document.createElement('aside');
    this.poemPanel.className = 'code-poem';
    this.poemPanel.setAttribute('aria-label', '冬夜代码诗');
    this.poemBody = document.createElement('pre');
    this.poemBody.className = 'code-poem__body';
    this.poemPanel.appendChild(this.poemBody);
    this.chromeLayer.appendChild(this.poemPanel);

    // 4. Subtle non-intrusive interaction toast & Polaroid focus action bar
    this.hintToast = document.createElement('div');
    this.hintToast.className = 'hud-toast';
    this.chromeLayer.appendChild(this.hintToast);

    this.polaroidBar = document.createElement('div');
    this.polaroidBar.className = 'polaroid-focus-bar';
    this.polaroidBar.innerHTML = `
      <span class="polaroid-hint">轻点卡片翻转背面寄语</span>
      <button class="hud-pill" type="button" data-action="close-polaroid">返回星海</button>
    `;
    this.polaroidHintText = this.polaroidBar.querySelector('.polaroid-hint') as HTMLElement;
    this.polaroidBar.querySelector('[data-action="close-polaroid"]')?.addEventListener('click', () => {
      this.callbacks.onUnfocusPolaroid();
    });
    this.chromeLayer.appendChild(this.polaroidBar);

    // 5. Bottom Centered Frosted Glass Dynamic Capsule + 3-Song Drawer
    this.capsuleWrap = document.createElement('div');
    this.capsuleWrap.className = 'capsule-dock';

    this.drawerEl = document.createElement('div');
    this.drawerEl.className = 'playlist-drawer';
    this.renderPlaylistItems();
    this.capsuleWrap.appendChild(this.drawerEl);

    const capsule = document.createElement('div');
    capsule.className = 'music-capsule';
    capsule.innerHTML = `
      <button class="cap-nav" data-action="prev" type="button" aria-label="上一首">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="15 18 9 12 15 6"></polyline>
        </svg>
      </button>
      <button class="cap-play" data-action="play" type="button" aria-label="播放或暂停">
        <span class="eq-bars" aria-hidden="true">
          <i></i><i></i><i></i><i></i>
        </span>
      </button>
      <button class="cap-center" data-action="drawer" type="button" aria-label="展开歌单">
        <span class="cap-title"></span>
        <span class="cap-meta"></span>
      </button>
      <button class="cap-nav" data-action="next" type="button" aria-label="下一首">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="9 18 15 12 9 6"></polyline>
        </svg>
      </button>
    `;

    this.playToggleBtn = capsule.querySelector('[data-action="play"]') as HTMLButtonElement;
    this.capsuleBtnTitle = capsule.querySelector('.cap-title') as HTMLElement;
    this.capsuleSkinTag = capsule.querySelector('.cap-meta') as HTMLElement;
    capsule.querySelectorAll('.eq-bars i').forEach((el) => this.eqBars.push(el as HTMLElement));

    capsule.querySelector('[data-action="prev"]')?.addEventListener('click', () => {
      this.bumpActivity();
      this.callbacks.onPrevTrack();
    });
    capsule.querySelector('[data-action="next"]')?.addEventListener('click', () => {
      this.bumpActivity();
      this.callbacks.onNextTrack();
    });
    this.playToggleBtn.addEventListener('click', () => {
      this.bumpActivity();
      this.callbacks.onTogglePlay();
    });
    capsule.querySelector('[data-action="drawer"]')?.addEventListener('click', () => {
      this.bumpActivity();
      this.toggleDrawer();
    });

    this.capsuleWrap.appendChild(capsule);
    this.chromeLayer.appendChild(this.capsuleWrap);
    this.root.appendChild(this.chromeLayer);

    // 6. Discreet corner restore button when "Hide All UI" is active
    this.restoreUiBtn = document.createElement('button');
    this.restoreUiBtn.className = 'ui-restore-dot';
    this.restoreUiBtn.type = 'button';
    this.restoreUiBtn.title = '恢复界面';
    this.restoreUiBtn.setAttribute('aria-label', '恢复界面');
    this.restoreUiBtn.addEventListener('click', () => {
      this.setUiHidden(false);
    });
    this.root.appendChild(this.restoreUiBtn);

    // Wake capsule from 4s idle fade on pointer activity
    window.addEventListener('pointermove', this.handleActivity, { passive: true });
    window.addEventListener('pointerdown', this.handleActivity, { passive: true });
    window.addEventListener('keydown', this.handleKeydown);

    this.setActiveTrack(0, false);
  }

  private renderPlaylistItems(): void {
    this.drawerEl.innerHTML = '';
    this.config.tracks.forEach((track, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'playlist-item';
      btn.dataset.index = String(idx);
      btn.innerHTML = `
        <span class="pl-idx">0${idx + 1}</span>
        <span class="pl-info">
          <span class="pl-title">${this.escapeHtml(track.title)}</span>
          <span class="pl-sub">${this.escapeHtml(track.skinLabel)} · ${this.escapeHtml(track.artist)}</span>
        </span>
        <span class="pl-swatch" style="background:${track.theme.accent}"></span>
      `;
      btn.addEventListener('click', () => {
        this.bumpActivity();
        this.closeDrawer();
        this.callbacks.onSelectTrack(idx);
      });
      this.drawerEl.appendChild(btn);
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private handleActivity = (): void => {
    if (this.chromeLayer.classList.contains('is-hidden')) return;
    this.bumpActivity();
  };

  private handleKeydown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (this.isDrawerOpen) this.closeDrawer();
      this.callbacks.onUnfocusPolaroid();
    }
    if (e.key === 'h' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      this.setUiHidden(!this.isUiHidden);
    }
  };

  public bumpActivity(): void {
    this.capsuleWrap.classList.remove('is-idle');
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
    }
    // 4-second idle auto-fade for the dynamic glass capsule
    this.idleTimer = window.setTimeout(() => {
      if (!this.isDrawerOpen && !this.isUiHidden) {
        this.capsuleWrap.classList.add('is-idle');
      }
    }, 4000);
  }

  public hideStandby(): void {
    this.standbyOverlay.classList.add('is-hidden');
  }

  public showChrome(startPoem = true): void {
    this.standbyOverlay.classList.add('is-hidden');
    if (!this.isUiHidden) {
      this.chromeLayer.classList.remove('is-hidden');
    }
    this.bumpActivity();
    if (startPoem) {
      const track = this.config.tracks[this.activeTrackIndex];
      if (track) this.typeCodePoem(track.codePoem);
    }
  }

  public hideChromeForIntro(): void {
    this.chromeLayer.classList.add('is-hidden');
    this.closeDrawer();
  }

  public setActiveTrack(index: number, runTypewriter = true): void {
    const track: TrackConfig | undefined = this.config.tracks[index];
    if (!track) return;
    this.activeTrackIndex = index;

    document.documentElement.style.setProperty('--accent', track.theme.accent);
    this.capsuleBtnTitle.textContent = track.title;
    this.capsuleSkinTag.textContent = track.skinLabel;

    this.drawerEl.querySelectorAll('.playlist-item').forEach((el) => {
      const itemIdx = Number((el as HTMLElement).dataset.index);
      el.classList.toggle('is-active', itemIdx === index);
    });

    if (runTypewriter) {
      this.typeCodePoem(track.codePoem);
    }
  }

  public setPlayingState(playing: boolean): void {
    this.isPlaying = playing;
    this.playToggleBtn.classList.toggle('is-paused', !playing);
  }

  public setNebulaState(enabled: boolean): void {
    this.isNebulaMode = enabled;
    this.nebulaBtn.classList.toggle('is-active', enabled);
    const label = this.nebulaBtn.querySelector('.pill-text');
    if (label) label.textContent = enabled ? '聚树' : '星云';
    this.poemPanel.classList.toggle('is-nebula-hidden', enabled);
    if (!enabled) {
      this.setPolaroidFocus(false, false);
    }
  }

  public setPolaroidFocus(focused: boolean, flipped: boolean): void {
    this.polaroidBar.classList.toggle('is-visible', focused);
    this.polaroidHintText.textContent = flipped ? '再点翻回照片正面' : '轻点拍立得翻转查看寄语';
  }

  public setPoemVisible(visible: boolean): void {
    this.isPoemVisible = visible;
    this.poemPanel.classList.toggle('is-collapsed', !visible);
    this.poemToggleBtn.classList.toggle('is-active', visible);
  }

  public setUiHidden(hidden: boolean): void {
    this.isUiHidden = hidden;
    this.chromeLayer.classList.toggle('is-hidden', hidden);
    this.restoreUiBtn.classList.toggle('is-visible', hidden);
    if (!hidden) {
      this.bumpActivity();
    }
  }

  public toggleDrawer(): void {
    this.isDrawerOpen = !this.isDrawerOpen;
    this.drawerEl.classList.toggle('is-open', this.isDrawerOpen);
    if (this.isDrawerOpen) {
      this.capsuleWrap.classList.remove('is-idle');
    } else {
      this.bumpActivity();
    }
  }

  public closeDrawer(): void {
    this.isDrawerOpen = false;
    this.drawerEl.classList.remove('is-open');
  }

  public showToast(message: string, durationMs = 2400): void {
    this.hintToast.textContent = message;
    this.hintToast.classList.add('is-visible');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.hintToast.classList.remove('is-visible');
    }, durationMs);
  }

  public updateEqualizer(bars: number[]): void {
    for (let i = 0; i < this.eqBars.length; i++) {
      const val = this.isPlaying ? Math.min(1, Math.max(0.16, bars[i * 2] ?? 0.2)) : 0.14;
      this.eqBars[i].style.transform = `scaleY(${val.toFixed(3)})`;
    }
  }

  private typeCodePoem(lines: string[]): void {
    if (this.typewriterTimer !== null) {
      window.clearInterval(this.typewriterTimer);
      this.typewriterTimer = null;
    }
    const fullText = lines.join('\n');
    let cursor = 0;
    this.poemBody.innerHTML = '<span class="poem-cursor"></span>';

    this.typewriterTimer = window.setInterval(() => {
      cursor += 3;
      if (cursor >= fullText.length) {
        cursor = fullText.length;
        if (this.typewriterTimer !== null) {
          window.clearInterval(this.typewriterTimer);
          this.typewriterTimer = null;
        }
      }
      const slice = fullText.slice(0, cursor);
      this.poemBody.innerHTML = `${this.highlightPoem(slice)}<span class="poem-cursor"></span>`;
    }, 18);
  }

  private highlightPoem(text: string): string {
    return text
      .split('\n')
      .map((line) => {
        const escaped = this.escapeHtml(line);
        const commentIdx = escaped.indexOf('//');
        if (commentIdx === 0) {
          return `<span class="tok-comment">${escaped}</span>`;
        }
        let codePart = commentIdx > 0 ? escaped.slice(0, commentIdx) : escaped;
        const commentPart = commentIdx > 0 ? `<span class="tok-comment">${escaped.slice(commentIdx)}</span>` : '';

        codePart = codePart
          .replace(/(&quot;[^&]*?&quot;)/g, '<span class="tok-str">$1</span>')
          .replace(/\b(const|let|while|if|for|of|return)\b/g, '<span class="tok-kw">$1</span>');
        return codePart + commentPart;
      })
      .join('\n');
  }

  public getState() {
    return {
      activeTrackIndex: this.activeTrackIndex,
      isDrawerOpen: this.isDrawerOpen,
      isPoemVisible: this.isPoemVisible,
      isUiHidden: this.isUiHidden,
      isNebulaMode: this.isNebulaMode,
    };
  }

  public dispose(): void {
    if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    if (this.typewriterTimer !== null) window.clearInterval(this.typewriterTimer);
    window.removeEventListener('pointermove', this.handleActivity);
    window.removeEventListener('pointerdown', this.handleActivity);
    window.removeEventListener('keydown', this.handleKeydown);
  }
}
