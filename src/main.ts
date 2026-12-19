/**
 * 小游戏入口 —— 对齐规格书 §1.1 / §3.1 / §3.4
 *
 * 职责：
 *  1. 创建主 Canvas，处理 DPR 缩放（一次 ctx.scale，之后全按逻辑像素画）
 *  2. 场景管理与切换
 *  3. 触摸事件分发
 *  4. 生命周期（onShow / onHide / onWindowResize）
 *  5. 启动参数解析（同题挑战 §10.2）
 *
 * ⚠️ 小游戏没有 DOM，没有 window/document。所有 API 都走 wx.*。
 */

import { Scene, RenderLoop, type SceneContext, type SceneId } from './scenes/Scene';
import { LoadingScene } from './scenes/LoadingScene';
import { HomeScene } from './scenes/HomeScene';
import { PlayScene } from './scenes/PlayScene';
import type { LevelBank } from './managers/LevelBank';
import { levelsOf, findLevel, resolveChallenge } from './managers/LevelBank';
import { pickEntryLevel, getEntryProgress } from './managers/EntryPlan';
import type { BoardMode, Difficulty } from './managers/Storage';
import {
  clearBoard,
  countCleared,
  loadBoard,
  loadDailyRecords,
  loadProfile,
  saveBoard,
  saveProfile,
  storageHasNoProfile,
} from './managers/Storage';
import { getDailyLevel } from './core/DailyMapper';
import { AdManager, toastAdFailed } from './managers/AdManager';
import { AudioHaptic } from './managers/AudioHaptic';
import { setupShareMenu } from './managers/ShareManager';
import { computeLayout, BANNER_GAP } from './utils/layout';
import {
  getScreenInfo,
  getLaunchQuery,
  createMainCanvas,
  log,
  toast,
  IS_DEV,
  type ScreenInfo,
} from './utils/platform';
import { todayStr } from './utils/time';
import type { ThemeId } from './ui/theme';
import { trackLaunch, trackAd } from './utils/analytics';
import {
  getCompletedFixtureLevel,
  makeCompletedSnapshot,
  parseDevEntryStage,
  prepareEntryStage,
} from './dev/DevFixtures';

class Game {
  private canvas!: Canvas;
  private ctx2d!: CanvasRenderingContext2D;
  private layout = computeLayout(getScreenInfo());
  private loop!: RenderLoop;
  private scene: Scene | null = null;
  private scenes = new Map<SceneId, Scene>();
  private bank: LevelBank | null = null;
  private ads = new AdManager();
  private audio = new AudioHaptic();
  private isNewUser = false;

  private sceneContext: SceneContext;

  constructor() {
    // ---- Canvas 与 DPR ----
    this.canvas = createMainCanvas();
    this.ctx2d = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.applyCanvasSize(getScreenInfo());

    this.sceneContext = {
      canvas: this.canvas,
      ctx: this.ctx2d,
      layout: this.layout,
      audio: this.audio,
      markDirty: () => {
        this.loop?.markDirty();
      },
      goto: (id, payload) => this.goto(id, payload),
    };

    this.loop = new RenderLoop(() => this.scene);
  }

  // -------------------------------------------------------------------------
  // 启动
  // -------------------------------------------------------------------------
  start(): void {
    // 首启不主动写存储：部分真机在 AppService 刚启动时 storage SDK 尚未就绪。
    // 默认档案先保存在内存，等首次设置或通关时再持久化。
    this.isNewUser = storageHasNoProfile();
    this.audio.sync(loadProfile());

    this.ads.init();
    // 开启右上角「···」菜单的转发入口。
    // 不调用时菜单里没有「转发」这一项，玩家会以为「分享没法用」。
    setupShareMenu();
    this.ensureScenes();

    this.loop.start();
    this.goto('LOADING', {
      onReady: (bank: LevelBank) => {
        this.bank = bank;
        this.enterInitialScene();
      },
    });
  }

  private ensureScenes(): void {
    if (this.scenes.size > 0) return;
    this.scenes.set('LOADING', new LoadingScene(this.sceneContext));
    this.scenes.set('HOME', new HomeScene(this.sceneContext));
    this.scenes.set('PLAY', new PlayScene(this.sceneContext));
  }

  /**
   * 题库就绪后的第一个场景（§3.4 启动参数解析）。
   *  - 有 ch 参数且合法 → 直接进同题挑战
   *  - 否则 → HOME
   */
  private enterInitialScene(): void {
    this.applyDevFixtures();
    const q = getLaunchQuery();
    if (this.bank) {
      trackLaunch({
        scene: q.scene,
        isNewUser: this.isNewUser,
        fromShare: !!q.ch,
        version: this.bank.version,
      });
    }
    if (q.ch && this.bank) {
      if (this.tryStartChallenge(q.ch, q.t, q.bv)) return;
    }
    this.gotoHome();
  }

  /** 仅开发版生效：通过启动参数快速构造入门阶段和已完成存档。 */
  private applyDevFixtures(): void {
    if (!IS_DEV || !this.bank) return;
    const q = getLaunchQuery();
    if (!q.devEntry && !q.devSave) return;

    const stage = parseDevEntryStage(q.devEntry);
    if (q.devEntry && !stage) {
      toast('[DEV] devEntry 仅支持 4x4 / 6x6 / practice');
    } else if (stage) {
      saveProfile(prepareEntryStage(this.bank, loadProfile(), stage));
      clearBoard('ENTRY');
      toast(`[DEV] 已切到 ${stage}`);
    }

    if (q.devSave === 'completed') {
      const level = getCompletedFixtureLevel(this.bank, stage ?? '6x6');
      if (level) {
        saveBoard(makeCompletedSnapshot(level));
        toast('[DEV] 已构造完成存档');
      }
    }
  }

  // -------------------------------------------------------------------------
  // 场景切换
  // -------------------------------------------------------------------------
  private goto(id: SceneId, payload?: unknown): void {
    const next = this.scenes.get(id);
    if (!next) {
      log.error('场景不存在', id);
      return;
    }
    this.scene?.onExit();
    this.scene = next;
    this.loop.setScene(next);
    next.onEnter(payload);
    this.sceneContext.markDirty();
  }

  private gotoHome(): void {
    if (!this.bank) return;
    this.ads.hideBanner();
    this.goto('HOME', {
      bank: this.bank,
      onStartNew: (d: Difficulty) => this.startNew(d),
      onContinue: (d: Difficulty) => this.resumeGame(d),
      onDaily: () => this.startDaily(),
      onUnlockTheme: (theme: ThemeId) => this.unlockTheme(theme),
    });
  }

  private async unlockTheme(theme: ThemeId): Promise<boolean> {
    const result = await this.ads.showRewarded();
    trackAd({
      type: 'rewarded',
      scene: 'theme',
      result: result === 'ok' ? 'ok' : result === 'not_ended' ? 'not_ended' : 'fail',
    });
    this.ads.markAdEnd();
    if (result === 'not_ended') {
      toast('看完视频才能解锁主题哦');
      return false;
    }
    if (result !== 'ok') {
      toastAdFailed();
      return false;
    }
    const profile = loadProfile();
    if (!profile.unlockedThemes.includes(theme)) {
      profile.unlockedThemes.push(theme);
      saveProfile(profile);
    }
    toast('主题已解锁');
    return true;
  }

  // -------------------------------------------------------------------------
  // 开局
  // -------------------------------------------------------------------------
  /** 选一道该难度下第一个未通关的题；全通关则随机 */
  private pickLevel(d: Difficulty) {
    const bank = this.bank!;
    if (d === 'ENTRY') {
      return pickEntryLevel(bank, loadProfile());
    }
    const pool = levelsOf(bank, d);
    if (pool.length === 0) return null;
    const profile = loadProfile();
    const done = countCleared(profile, d);
    if (done >= pool.length) {
      // 全通关：从已通关里随机，允许重玩
      return pool[Math.floor(Math.random() * pool.length)];
    }
    // 顺序推进：找第一个未通关的
    for (const lv of pool) {
      const idx = parseInt(lv.id.split('_')[1] ?? '0', 10) - 1;
      const bits = profile.clearedBits[d] ?? '';
      if (bits[idx] !== '1') return lv;
    }
    return pool[0];
  }

  private startNew(d: Difficulty): void {
    if (!this.bank) return;
    const level = this.pickLevel(d);
    if (!level) {
      toast('题库为空');
      return;
    }
    // 新局覆盖旧存档（该难度）
    this.enterPlay({ mode: d, level, resume: false });
  }

  private resumeGame(d: Difficulty): void {
    if (!this.bank) return;
    const snap = loadBoard(d);
    if (!snap) {
      this.startNew(d);
      return;
    }
    const level = findLevel(this.bank, snap.levelId);
    if (!level) {
      // 题库更新后找不到该题，降级为新局
      toast('题库已更新，为你打开新题');
      this.startNew(d);
      return;
    }
    this.enterPlay({ mode: d, level, resume: true });
  }

  private startDaily(): void {
    if (!this.bank) return;
    const dateStr = todayStr();
    const entry = getEntryProgress(this.bank, loadProfile());
    if (!entry.tutorialDone) {
      toast(`先完成 ${entry.tutorialTotal} 关入门教学，再挑战每日题目`);
      return;
    }
    const sel = getDailyLevel(this.bank, dateStr);
    if (!sel) {
      toast('今日题目暂不可用');
      return;
    }

    // 今天已经完成过 → 回看已完成盘面与成绩。
    // 通关时 clearBoard('DAILY') 已删存档，若照常进对局会开出一张新的空盘，
    // 玩家会以为「查看成绩」把进度弄丢了。
    const rec = loadDailyRecords();
    if (rec.completedDates.includes(dateStr)) {
      this.enterPlay({
        mode: 'DAILY',
        level: sel.level,
        resume: false,
        dateStr,
        review: { seconds: rec.dailyTimes[dateStr] ?? 0 },
      });
      return;
    }

    // 有今日存档则恢复（§6.2：dateStr 不等则丢弃）
    const snap = loadBoard('DAILY');
    const canResume = !!snap && snap.dateStr === dateStr && snap.levelId === sel.level.id;

    this.enterPlay({
      mode: 'DAILY',
      level: sel.level,
      resume: canResume,
      dateStr,
    });
  }

  /** 同题挑战（§10.2）：解析 → 接受 / 同难度降级 / 忽略 */
  private tryStartChallenge(ch: string, t?: string, bv?: string): boolean {
    if (!this.bank) return false;
    const plan = resolveChallenge(this.bank, ch, t, bv);
    if (plan.kind === 'ignore') return false;

    if (plan.kind === 'fallback') {
      toast('题库已更新，已为你打开同难度新题');
      this.startNew(plan.difficulty);
      return true;
    }

    const snap = loadBoard('CHALLENGE');
    const canResume = !!snap && snap.levelId === plan.level.id;

    this.enterPlay({
      mode: 'CHALLENGE',
      level: plan.level,
      resume: canResume,
      opponentSeconds: plan.opponentSeconds,
    });
    return true;
  }

  private enterPlay(opts: {
    mode: BoardMode;
    level: NonNullable<ReturnType<typeof findLevel>>;
    resume: boolean;
    dateStr?: string;
    opponentSeconds?: number;
    review?: { seconds: number };
  }): void {
    const { mode, level, resume, dateStr, opponentSeconds, review } = opts;

    // 按盘面阶数重算布局（4/6 阶键盘键数不同，棋盘格子也不同）
    const info = getScreenInfo();
    this.layout = computeLayout(info, { n: level.size });
    this.sceneContext.layout = this.layout;

    this.goto('PLAY', {
      bank: this.bank,
      mode,
      level,
      dateStr,
      opponentSeconds,
      resume,
      review,
      ads: this.ads,
      onExit: () => {
        this.gotoHome();
      },
      onNext: (nextMode: BoardMode, difficulty: Difficulty) => {
        if (nextMode === 'DAILY') {
          this.startDaily();
        } else if (nextMode === 'CHALLENGE') {
          this.gotoHome();
        } else {
          this.startNew(difficulty);
        }
      },
    });

    // Banner 只在 PLAY 显示（§9.5）
    this.showBannerForPlay();
  }

  private showBannerForPlay(): void {
    const info = getScreenInfo();
    // Banner 是原生组件，坐标是物理像素（§9.5）
    const boardBottom = this.layout.board.y + this.layout.board.size;
    const topLogical = boardBottom + BANNER_GAP;
    const topPx = Math.round(Math.min(topLogical, this.layout.banner.y) * info.pixelRatio);
    const leftPx = 0;
    this.ads.showBanner(topPx, leftPx);
  }

  // -------------------------------------------------------------------------
  // 尺寸 / 生命周期
  // -------------------------------------------------------------------------
  private applyCanvasSize(info: ScreenInfo): void {
    const dpr = info.pixelRatio || 2;
    this.canvas.width = Math.round(info.width * dpr);
    this.canvas.height = Math.round(info.height * dpr);
    // 一次 scale，之后全部按逻辑像素绘制（§5.1）
    this.ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx2d.scale(dpr, dpr);
    this.ctx2d.textBaseline = 'middle';
  }

  onShow(): void {
    this.scene?.onShow();
    this.sceneContext.markDirty();
  }

  onHide(): void {
    this.scene?.onHide();
  }

  onResize(): void {
    const info = getScreenInfo();
    this.applyCanvasSize(info);
    const n = this.layout.boardSize;
    this.layout = computeLayout(info, { n });
    this.sceneContext.layout = this.layout;
    this.scene?.onResize(this.layout);
    this.sceneContext.markDirty();
  }

  /** 触摸分发 —— 只处理 touchstart（数独不需要拖拽） */
  dispatchTouch(clientX: number, clientY: number): void {
    const s = this.scene;
    if (!s) return;
    // 触摸坐标已是逻辑像素（小游戏 touch 坐标基于逻辑像素）
    if (s.onTouchStart(clientX, clientY)) {
      this.sceneContext.markDirty();
    }
  }
}

// ===========================================================================
// 全局挂载 —— 小游戏要求顶层直接调用 wx API，没有 onLaunch 回调
// ===========================================================================
let game: Game | null = null;

try {
  game = new Game();
  game.start();
} catch (e) {
  console.error('游戏启动失败', e);
}

if (typeof wx !== 'undefined') {
  wx.onShow(() => game?.onShow());
  wx.onHide(() => game?.onHide());
  wx.onWindowResize(() => game?.onResize());

  // 触摸事件：小游戏用 wx.onTouchStart 等全局事件
  wx.onTouchStart((res) => {
    const t = res.touches[0];
    if (!t) return;
    game?.dispatchTouch(t.clientX, t.clientY);
  });
}

export {};
