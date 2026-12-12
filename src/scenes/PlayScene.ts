/**
 * 对局场景 —— 对齐规格书 §3.1 / §3.2 / §3.3 / §5
 *
 * 这是整个游戏最复杂的场景，承担：
 *  - 棋盘渲染 + 四维高亮（§5.2）
 *  - 输入分发：键盘数字、工具栏、棋盘选格
 *  - 计时器（唯一真实时间源 Date.now 差值）
 *  - 存档读写（返回大厅 / onHide / 扣心后）
 *  - 通关结算 / 复活 / 暂停
 *  - 提示（含 L5 链式「先消候选再定数」）
 *
 * 子状态（§3.1 明确：PLAY_PAUSED / WIN 不是独立场景，是 PLAY 的子状态）
 */

import { Scene, type SceneContext } from './Scene';
import { BoardModel } from '../core/BoardModel';
import type { Level, LevelBank } from '../managers/LevelBank';
import { levelsOf } from '../managers/LevelBank';
import { getEntryProgress, isTutorialLevel } from '../managers/EntryPlan';
import type { BoardMode, Difficulty } from '../managers/Storage';
import {
  clearBoard,
  loadBoard,
  loadDailyRecords,
  loadProfile,
  markCleared,
  saveBoard,
  saveDailyRecords,
  saveProfile,
} from '../managers/Storage';
import { recordDailyCompletion, currentStreak } from '../core/DailyMapper';
import { GameTimer, formatTime } from '../utils/time';
import { computeLayout, FONT, hitTest } from '../utils/layout';
import { getTheme } from '../ui/theme';
import { clear, dim, drawText, fillCircle, fillRoundRect } from '../ui/draw';
import { drawButton, drawCard, withAlpha } from '../ui/components';
import { drawIcon } from '../ui/icons';
import { drawBoard, drawHud, drawKeypad, drawToolbar } from '../ui/BoardRenderer';
import type { KeyHit, ToolHit } from '../ui/BoardRenderer';
import { WinModal, type WinAction, type WinInfo } from '../ui/WinModal';
import { ReviveModal, type ReviveAction } from '../ui/ReviveModal';
import { AdManager, toastAdFailed } from '../managers/AdManager';
import { ShareManager, type SharePayload } from '../managers/ShareManager';
import { toast, log, getScreenInfo, isDevtools } from '../utils/platform';
import { solveStep } from '../core/solver/humanSolver';
import { setExplainer } from '../core/solver/techniques';
import { makeExplainer } from '../core/solver/explain';
import type { HintStep } from '../core/solver/types';

export interface PlayPayload {
  bank: LevelBank;
  mode: BoardMode;
  level: Level;
  /** 每日挑战的日期（仅 DAILY） */
  dateStr?: string;
  /** 挑战模式的对手用时（仅 CHALLENGE） */
  opponentSeconds?: number;
  /** true = 从存档恢复 */
  resume: boolean;
  ads: AdManager;
  onExit: (result: 'home') => void;
  onNext: (mode: BoardMode, difficulty: Difficulty) => void;
}

type SubState = 'PLAY' | 'PAUSED' | 'REVIVE' | 'WIN';

/** 提示高亮持续时间 */
const HINT_HIGHLIGHT_MS = 4000;
/** 通关后延迟多久弹结算（让玩家看到最后一步） */
const WIN_DELAY_MS = 500;

export class PlayScene extends Scene {
  private payload: PlayPayload | null = null;
  private board: BoardModel | null = null;
  private timer = new GameTimer();

  private selected = -1;
  private noteMode = false;
  private subState: SubState = 'PLAY';
  private tutorialLevel = false;
  private showTutorialGuide = false;
  private tutorialButtonRect = { x: 0, y: 0, w: 0, h: 0 };

  private winModal = new WinModal();
  private reviveModal = new ReviveModal();
  private shareManager = new ShareManager();
  private sharePosterPath: string | null = null;
  private sharePosterState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private winInfo: WinInfo | null = null;
  private winAt = 0;

  /** 提示状态 */
  private hintStep: HintStep | null = null;
  private hintUntil = 0;
  /** 提示按钮文案：首次免费，之后「看视频」 */
  private hintLabel = '提示';

  /** 命中区（每帧 draw 时重建） */
  private toolHits: ToolHit[] = [];
  private keyHits: KeyHit[] = [];
  private hudHits = { back: { x: 0, y: 0, w: 0, h: 0 }, pause: { x: 0, y: 0, w: 0, h: 0 } };

  /** 存档节流：避免每次操作都写存储 */
  private lastSaveAt = 0;
  /** 上一 tick 是否处于错误闪烁中，用于在闪烁结束时触发一次重绘 */
  private wasFlashing = false;
  constructor(ctx: SceneContext) {
    super('PLAY', ctx);
  }

  // ==========================================================================
  // 生命周期
  // ==========================================================================
  onEnter(payload?: unknown): void {
    const p = payload as PlayPayload;
    this.payload = p;
    const profile = loadProfile();
    this.ctx.audio.sync(profile);
    const entryProgress = getEntryProgress(p.bank, profile);
    this.tutorialLevel = p.mode === 'ENTRY' && isTutorialLevel(p.bank, p.level.id);
    this.showTutorialGuide =
      this.tutorialLevel && !p.resume && entryProgress.tutorialCleared === 0;

    const hearts = p.mode === 'MEDIUM' || p.mode === 'HARD' ? 3 : 0;
    this.board = new BoardModel(p.level, { hearts });
    this.selected = -1;
    this.noteMode = false;
    this.subState = 'PLAY';
    this.winInfo = null;
    this.sharePosterPath = null;
    this.sharePosterState = 'idle';
    this.hintStep = null;
    this.hintUntil = 0;

    // 按盘面阶数重算布局（4/6 阶键盘键数不同）
    const info = getScreenInfo();
    this.ctx.layout = computeLayout(info, { n: p.level.size });

    // 每局新建文案生成器（§7.3：同局内不重复，跨局仍有随机性）
    setExplainer(makeExplainer({ avoidLast: true }));

    if (p.resume) {
      const snap = loadBoard(p.mode);
      if (snap && snap.levelId === p.level.id) {
        this.board.restore(snap);
        this.timer.restore(snap.elapsedSeconds);
        // 兼容旧存档 / 异常退出：满盘恢复后必须立即结算，
        // 否则会停留在一个无法继续操作的已完成界面。
        if (this.board.isFull && this.board.isSolved) {
          this.onWin();
          if (this.winInfo) this.winModal.show(this.winInfo);
          this.ctx.markDirty();
          return;
        }
      } else {
        // 存档与题目不匹配（题库更新 / 被清理），当作新局
        this.timer.reset();
        this.timer.pause(); // 等首次操作再启动（§3.3）
      }
    } else {
      this.timer.reset();
      this.timer.pause(); // 新局也等首次操作启动，避免选格思考被计时
    }

    this.refreshHintLabel();
    this.winModal.hide();
    this.reviveModal.hide();
    this.ctx.markDirty();
  }

  onExit(): void {
    this.persist();
    this.payload?.ads.hideBanner();
  }

  onShow(): void {
    // §3.2：切回来不自动恢复计时，等首次操作
    this.ctx.markDirty();
  }

  onHide(): void {
    this.timer.pause();
    this.persist();
  }

  onTick(): void {
    if (this.timer.checkCap()) {
      toast('本局用时过长，已暂停');
      this.ctx.markDirty();
      return;
    }
    // 提示高亮到期自动清除
    if (this.hintStep && Date.now() > this.hintUntil) {
      this.hintStep = null;
      this.ctx.markDirty();
    }
    // 错误闪烁到期需要重绘一次把红底擦掉。
    // BoardModel.flashingCell() 会在过期时自动把索引置 -1，
    // 但若这里不主动重绘，画面上会残留红色 —— 因为脏标记机制下没人触发 draw。
    if (this.wasFlashing) {
      if (this.board?.flashingCell() === -1) {
        this.wasFlashing = false;
        this.ctx.markDirty();
      }
    } else if (this.board && this.board.flashingCell() !== -1) {
      this.wasFlashing = true;
    }
    // 通关延迟弹窗
    if (this.subState === 'WIN' && this.winInfo && !this.winModal.visible && Date.now() - this.winAt >= WIN_DELAY_MS) {
      this.winModal.show(this.winInfo);
      this.ctx.markDirty();
    }
    // 暂停中弹窗由各自逻辑控制，这里只需确保 HUD 时间刷新
    if (this.timer.running) this.ctx.markDirty();
  }

  // ==========================================================================
  // 渲染
  // ==========================================================================
  draw(): void {
    const board = this.board;
    const p = this.payload;
    if (!board || !p) return;

    const { ctx, layout } = this.ctx;
    const theme = getTheme(loadProfile().currentTheme);

    clear(ctx, layout.screenW, layout.screenH, theme.bg);

    // ---- HUD ----
    this.hudHits = drawHud(ctx, layout, theme, {
      timeText: formatTime(this.timer.seconds()),
      hearts: board.hearts,
      heartsEnabled: board.heartsEnabled,
      difficultyLabel: this.difficultyLabel(p),
      subtitle: this.hudSubtitle(p),
      paused: !this.timer.running && this.subState === 'PLAY',
    });

    // ---- 棋盘 ----
    const flashing = board.flashingCell();
    drawBoard(ctx, board, layout, theme, { selected: this.selected, flashing });

    // ---- 提示高亮 ----
    if (this.hintStep) this.drawHintOverlay(ctx, layout, theme, this.hintStep);

    // ---- 工具栏 ----
    this.toolHits = drawToolbar(ctx, layout, theme, {
      canUndo: board.canUndo,
      noteMode: this.noteMode,
      hintLabel: this.hintLabel,
      hintEnabled: this.subState === 'PLAY',
    });

    // ---- 键盘 ----
    this.keyHits = drawKeypad(ctx, layout, theme, board);

    // ---- 提示文案条 ----
    if (this.hintStep) this.drawHintBar(ctx, layout, theme, this.hintStep);

    // ---- 入门操作引导（仅首次教学局）----
    if (this.showTutorialGuide && this.subState === 'PLAY') {
      this.drawTutorialGuide(ctx, layout, theme);
    }

    // ---- 弹窗 ----
    if (this.subState === 'WIN') this.winModal.draw(ctx, layout, theme);
    if (this.subState === 'REVIVE') this.reviveModal.draw(ctx, layout, theme);
    if (this.subState === 'PAUSED') this.drawPauseOverlay(ctx, layout, theme);
  }

  private difficultyLabel(p: PlayPayload): string {
    switch (p.mode) {
      case 'ENTRY':
        return `入门教学 ${p.level.size}×${p.level.size}`;
      case 'EASY':
        return '简单';
      case 'MEDIUM':
        return '中等';
      case 'HARD':
        return '困难';
      case 'DAILY':
        return `每日挑战`;
      case 'CHALLENGE':
        return '同题挑战';
    }
  }

  private hudSubtitle(p: PlayPayload): string | undefined {
    if (p.mode === 'ENTRY' && this.tutorialLevel) {
      return p.level.size === 4 ? '教学关 · 先找唯一空位' : '教学关 · 用排除法找位置';
    }
    if (p.mode === 'DAILY' && p.dateStr) return p.dateStr;
    if (p.mode === 'CHALLENGE' && p.opponentSeconds !== undefined) {
      return `对手用时 ${formatTime(p.opponentSeconds)}`;
    }
    return undefined;
  }

  /** 提示高亮：证据格绿色、排除格红色 */
  private drawHintOverlay(
    ctx: CanvasRenderingContext2D,
    layout: ReturnType<typeof computeLayout>,
    theme: ReturnType<typeof getTheme>,
    step: HintStep
  ): void {
    const board = this.board!;
    const n = board.n;
    const { x, y, size } = layout.board;
    const cell = size / n;

    // 脉冲效果：用剩余时间做 alpha
    const remain = Math.max(0, this.hintUntil - Date.now());
    const alpha = 0.25 + 0.25 * Math.sin((HINT_HIGHLIGHT_MS - remain) / 180);

    for (const e of step.evidenceCells) {
      ctx.globalAlpha = alpha;
      fillRoundRect(ctx, x + e.c * cell + 2, y + e.r * cell + 2, cell - 4, cell - 4, 4, '#2E7D32');
    }
    for (const e of step.eliminatedCells) {
      ctx.globalAlpha = alpha;
      fillRoundRect(ctx, x + e.c * cell + 2, y + e.r * cell + 2, cell - 4, cell - 4, 4, theme.err);
    }
    if (step.targetCell) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#2E7D32';
      ctx.lineWidth = 3;
      ctx.strokeRect(
        x + step.targetCell.c * cell + 2,
        y + step.targetCell.r * cell + 2,
        cell - 4,
        cell - 4
      );
    }
    ctx.globalAlpha = 1;
  }

  /** 提示文案条：贴在工具栏上方，避免遮挡棋盘 */
  private drawHintBar(
    ctx: CanvasRenderingContext2D,
    layout: ReturnType<typeof computeLayout>,
    theme: ReturnType<typeof getTheme>,
    step: HintStep
  ): void {
    const { screenW } = layout;
    const barH = 52;
    const barW = screenW - 32;
    const barX = 16;
    const barY = layout.toolbar.y - barH - 8;

    drawCard(ctx, { x: barX, y: barY, w: barW, h: barH }, theme, { radius: 10 });
    fillRoundRect(ctx, barX + 10, barY + 14, 28, 24, 7, withAlpha(theme.textUser, 0.13));

    // 等级标签
    drawText(ctx, `L${step.level}`, barX + 24, barY + barH / 2, {
      size: FONT.xs,
      color: theme.textUser,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    // 文案：最多两行，超出按 maxWidth 压缩
    drawText(ctx, step.explanation, barX + 48, barY + barH / 2, {
      size: FONT.sm,
      color: theme.textGiven,
      baseline: 'middle',
      maxWidth: barW - 60,
    });
  }

  private drawTutorialGuide(
    ctx: CanvasRenderingContext2D,
    layout: ReturnType<typeof computeLayout>,
    theme: ReturnType<typeof getTheme>
  ): void {
    dim(ctx, layout.screenW, layout.screenH, 0.58);
    const cardW = Math.min(layout.screenW - 64, 320);
    const cardH = 310;
    const cardX = (layout.screenW - cardW) / 2;
    const cardY = (layout.screenH - cardH) / 2;
    const cx = layout.screenW / 2;

    drawCard(ctx, { x: cardX, y: cardY, w: cardW, h: cardH }, theme, { radius: 16 });
    fillCircle(ctx, cx, cardY + 42, 24, withAlpha(theme.textUser, 0.14));
    drawIcon(ctx, 'grid', cx, cardY + 42, 22, theme.textUser);
    drawText(ctx, '入门教学', cx, cardY + 82, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, '1  先点一个空格', cardX + 26, cardY + 122, {
      size: FONT.sm,
      color: theme.textGiven,
      baseline: 'middle',
    });
    drawText(ctx, '2  再点数字键填入', cardX + 26, cardY + 154, {
      size: FONT.sm,
      color: theme.textGiven,
      baseline: 'middle',
    });
    drawText(ctx, '3  填错会自动清空', cardX + 26, cardY + 186, {
      size: FONT.sm,
      color: theme.textGiven,
      baseline: 'middle',
    });
    drawText(ctx, '填错不会写入棋盘，可以放心练习', cardX + 26, cardY + 216, {
      size: FONT.xs,
      color: theme.lineBold,
      baseline: 'middle',
    });

    this.tutorialButtonRect = {
      x: cardX + 20,
      y: cardY + cardH - 68,
      w: cardW - 40,
      h: 48,
    };
    drawButton(ctx, this.tutorialButtonRect, '开始第 1 关', theme, {
      variant: 'primary',
      radius: 10,
    });
  }

  private drawPauseOverlay(
    ctx: CanvasRenderingContext2D,
    layout: ReturnType<typeof computeLayout>,
    theme: ReturnType<typeof getTheme>
  ): void {
    dim(ctx, layout.screenW, layout.screenH, 0.52);
    const cx = layout.screenW / 2;
    const cy = layout.screenH / 2;
    const cardW = Math.min(layout.screenW - 96, 280);
    const cardH = 176;
    drawCard(
      ctx,
      { x: cx - cardW / 2, y: cy - cardH / 2, w: cardW, h: cardH },
      theme,
      { radius: 16 }
    );
    fillCircle(ctx, cx, cy - 40, 24, withAlpha(theme.textUser, 0.14));
    drawIcon(ctx, 'play', cx + 1, cy - 40, 22, theme.textUser);
    drawText(ctx, '已暂停', cx, cy + 12, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, '点击任意位置继续', cx, cy + 42, {
      size: FONT.xs,
      color: theme.lineBold,
      align: 'center',
      baseline: 'middle',
    });
  }

  // ==========================================================================
  // 触摸分发
  // ==========================================================================
  onTouchStart(x: number, y: number): boolean {
    const board = this.board;
    if (!board) return false;

    if (this.showTutorialGuide) {
      if (hitTest(x, y, this.tutorialButtonRect)) {
        this.showTutorialGuide = false;
        this.ctx.markDirty();
      }
      return true;
    }

    // ---- 弹窗优先 ----
    if (this.subState === 'WIN') {
      const hit = this.winModal.hitTest(x, y);
      if (hit?.action) this.handleWinAction(hit.action);
      return true;
    }
    if (this.subState === 'REVIVE') {
      const act = this.reviveModal.hitTest(x, y);
      if (act) this.handleReviveAction(act);
      return true;
    }
    if (this.subState === 'PAUSED') {
      this.resume();
      return true;
    }

    // ---- HUD ----
    const { layout } = this.ctx;
    const hb = this.hudHits.back;
    if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) {
      this.exitToHome();
      return true;
    }
    const hp = this.hudHits.pause;
    if (x >= hp.x && x <= hp.x + hp.w && y >= hp.y && y <= hp.y + hp.h) {
      this.pause();
      return true;
    }

    // ---- 工具栏 ----
    for (const t of this.toolHits) {
      const r = t.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        this.handleTool(t.id);
        return true;
      }
    }

    // ---- 键盘 ----
    for (const k of this.keyHits) {
      const r = k.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        if (k.disabled) return true; // 置灰键无响应，不播音效（§5.6）
        this.handleKey(k.value);
        return true;
      }
    }

    // ---- 棋盘选格 ----
    const b = layout.board;
    if (x >= b.x && x <= b.x + b.size && y >= b.y && y <= b.y + b.size) {
      const cell = b.size / board.n;
      const c = Math.floor((x - b.x) / cell);
      const r = Math.floor((y - b.y) / cell);
      const idx = r * board.n + c;
      if (idx !== this.selected) {
        this.selected = idx;
        this.ctx.audio.play('tap');
        // 选格不启动计时（§3.3 只在落子/擦除/笔记/提示时启动）
        this.ctx.markDirty();
      }
      return true;
    }

    return false;
  }

  // ==========================================================================
  // 交互处理
  // ==========================================================================
  private handleKey(v: number): void {
    const board = this.board!;
    if (this.selected < 0) {
      toast('先点一个格子');
      return;
    }

    this.ensureTimerRunning();
    const res = board.input(this.selected, v, this.noteMode);

    switch (res.kind) {
      case 'ignored':
        return;
      case 'note':
        this.ctx.markDirty();
        this.throttledSave();
        return;
      case 'correct':
        this.ctx.audio.vibrate('light');
        this.ctx.audio.play(res.unitsCompleted > 0 ? 'line' : 'place');
        this.ctx.markDirty();
        this.afterMove();
        return;
      case 'wrong':
        this.ctx.audio.vibrate(board.heartsEnabled ? 'medium' : 'light');
        this.ctx.audio.play(board.heartsEnabled ? 'heartbreak' : 'error');
        this.ctx.markDirty();
        // 扣心后立即写存档（§5.3 防杀后台白嫖）
        this.persist();
        if (res.needRevive) {
          this.timer.pause();
          this.subState = 'REVIVE';
          this.reviveModal.show();
          this.ctx.markDirty();
        }
        return;
    }
  }

  private handleTool(id: ToolHit['id']): void {
    const board = this.board!;
    switch (id) {
      case 'undo': {
        const idx = board.undo();
        if (idx >= 0) {
          this.selected = idx;
          this.ctx.audio.play('undo');
          this.ctx.markDirty();
          this.throttledSave();
        }
        break;
      }
      case 'erase': {
        if (this.selected < 0) {
          toast('先点一个格子');
          break;
        }
        this.ensureTimerRunning();
        if (board.erase(this.selected)) {
          this.ctx.audio.play('tap');
          this.ctx.markDirty();
          this.throttledSave();
        }
        break;
      }
      case 'notes': {
        this.noteMode = !this.noteMode;
        this.ctx.audio.play('tap');
        this.ctx.markDirty();
        break;
      }
      case 'hint':
        this.ctx.audio.play('tap');
        void this.doHint();
        break;
    }
  }

  /** 提示流程：免费一次 → 之后看广告（§9.2） */
  private async doHint(): Promise<void> {
    const board = this.board!;
    const p = this.payload!;

    if (!board.freeHintUsed) {
      board.freeHintUsed = true;
      this.applyHintStep();
      this.refreshHintLabel();
      this.persist();
      return;
    }

    // 已用免费次数 → 看广告
    this.timer.pause();
    const res = await p.ads.showRewarded();
    p.ads.markAdEnd();
    if (res === 'ok') {
      this.applyHintStep();
      this.refreshHintLabel();
      this.persist();
    } else if (res === 'not_ended') {
      toast('看完视频才能获得提示哦');
    } else {
      toastAdFailed();
    }
    this.ctx.markDirty();
  }

  /** 跑一步求解器并应用（含 L5 链式处理，§7.2） */
  private applyHintStep(): void {
    const board = this.board!;
    const st = board.toSolverState();
    const step = solveStep(st);
    if (!step) {
      toast('当前盘面无法推导，请检查是否有填错的数字');
      return;
    }

    this.ensureTimerRunning();
    board.applyHint(step);
    this.hintStep = step;
    this.hintUntil = Date.now() + HINT_HIGHLIGHT_MS;

    // L5 只消候选不填数 → 立即再跑一次，让玩家看懂完整链路（§7.2）
    if (!step.targetCell) {
      const st2 = board.toSolverState();
      const step2 = solveStep(st2);
      if (step2?.targetCell && step2.targetValue !== undefined) {
        // 把第二步也应用掉，但高亮仍以第一步（消候选）为主，
        // 第二步的填数作为「顺带结果」呈现
        board.applyHint(step2);
        this.hintStep = step2;
      }
    }

    this.ctx.markDirty();
    this.afterMove();
  }

  private refreshHintLabel(): void {
    const board = this.board;
    this.hintLabel = board && !board.freeHintUsed ? '提示' : '提示+';
  }

  /** 每次落子/提示后的统一后处理：判定通关 + 存档 */
  private afterMove(): void {
    const board = this.board!;
    if (board.isFull && board.isSolved) {
      this.onWin();
      return;
    }
    this.throttledSave();
  }

  // ==========================================================================
  // 通关
  // ==========================================================================
  private onWin(): void {
    const p = this.payload!;

    // 1. 停表
    const elapsed = this.timer.stop();

    // 2. 震动
    this.ctx.audio.play('win');
    for (let i = 0; i < 3; i++) {
      setTimeout(() => this.ctx.audio.vibrate('light'), i * 120);
    }

    const profile = loadProfile();
    const isDaily = p.mode === 'DAILY';
    const isChallenge = p.mode === 'CHALLENGE';
    const diffKey = (isDaily || isChallenge ? null : (p.mode as Difficulty)) ?? null;
    const entryBefore = p.mode === 'ENTRY' ? getEntryProgress(p.bank, profile) : null;

    let isFirstClear = false;
    let prevBest = 0;
    let isNewBest = false;
    let streak: number | undefined;

    // 3. 进度置位（§5.7 第 3 步）
    //    每日/挑战模式不计入主线进度（§6.4 / §10.2）
    if (diffKey) {
      const total = levelsOf(p.bank, diffKey).length;
      isFirstClear = markCleared(profile, p.level.id, diffKey, total);

      // 4. 更新 bestTimes
      prevBest = profile.bestTimes[diffKey] ?? 0;
      if (prevBest === 0 || elapsed < prevBest) {
        profile.bestTimes[diffKey] = elapsed;
        isNewBest = true;
      }
    } else {
      prevBest = 0;
    }

    // 5. totalCleared += 1（每日/挑战也计入）
    profile.totalCleared += 1;

    // 每日挑战：记录日期 + 连续天数
    if (isDaily && p.dateStr) {
      const rec = loadDailyRecords();
      const r = recordDailyCompletion(p.dateStr, rec);
      if (r.ok && r.isNew) saveDailyRecords(r.records);
      if (!r.ok) toast('仅支持挑战今日题目');
      streak = currentStreak(r.records, p.dateStr);
    }

    saveProfile(profile);

    if (entryBefore && !entryBefore.tutorialDone) {
      const entryAfter = getEntryProgress(p.bank, profile);
      if (entryAfter.tutorialDone) {
        setTimeout(() => toast('入门教学完成，已解锁自由练习'), 800);
      }
    }

    // 6. 上报开放数据域（MVP 阶段先留桩，§11）
    this.reportScore(profile.totalCleared, isDaily ? elapsed : 0, p.dateStr);

    // 7. 清除该难度存档
    clearBoard(p.mode);

    // 8. 更新广告状态
    p.ads.onGameFinished();
    p.ads.hideBanner();

    // 9. 组装结算信息
    this.winInfo = {
      mode: isDaily ? 'DAILY' : isChallenge ? 'CHALLENGE' : 'MAIN',
      difficultyLabel: this.difficultyLabel(p),
      elapsedSeconds: elapsed,
      prevBestSeconds: prevBest,
      isNewBest,
      streak,
      opponentSeconds: p.opponentSeconds,
      isFirstClear,
    };
    this.winAt = Date.now();
    this.subState = 'WIN';
    void this.prepareSharePoster();
    this.ctx.markDirty();
  }

  /** 开放数据域上报（§11）；失败静默，不影响主流程 */
  private reportScore(totalCleared: number, dailyBest: number, dailyDate?: string): void {
    try {
      const odc = wx.getOpenDataContext?.();
      if (!odc) return;
      odc.postMessage({
        type: 'report',
        totalCleared,
        dailyBest,
        dailyDate,
        ts: Date.now(),
      });
    } catch (e) {
      log.warn('上报开放数据域失败', e);
    }
  }

  private handleWinAction(action: WinAction): void {
    const p = this.payload!;
    if (action !== 'share') this.winModal.hide();

    switch (action) {
      case 'next':
      case 'retry': {
        // 每日挑战 / 同题挑战没有「下一局」的语义：
        //   DAILY 明天才有新题 → 回大厅（卡片会显示今日已完成）
        //   CHALLENGE 是对手指定的题 → 重玩同一题
        // 绝不能把它们映射成 EASY，否则会覆盖玩家的 EASY 存档。
        const nextMode: BoardMode = p.mode === 'CHALLENGE' ? 'CHALLENGE' : p.mode;
        const diff: Difficulty = (p.mode === 'DAILY' || p.mode === 'CHALLENGE'
          ? 'EASY'
          : p.mode) as Difficulty;

        if (p.mode === 'DAILY') {
          p.onExit('home');
          break;
        }

        // 插屏频控（§9.4）：满足条件才弹
        void p.ads.showInterstitial().then((shown) => {
          p.onNext(nextMode, diff);
          if (shown) p.ads.markAdEnd();
        });
        break;
      }
      case 'home':
        p.onExit('home');
        break;
      case 'share':
        this.shareCurrent();
        break;
    }
  }

  private handleReviveAction(action: ReviveAction): void {
    if (action === 'giveup') {
      this.reviveModal.hide();
      // 放弃 = 清存档 + 返回大厅
      const p = this.payload!;
      clearBoard(p.mode);
      p.onExit('home');
      return;
    }

    // 复活：看广告
    const p = this.payload!;
    this.reviveModal.setLoading(true);
    this.ctx.markDirty();
    void p.ads.showRewarded().then((res) => {
      p.ads.markAdEnd();
      if (res === 'ok') {
        this.board!.hearts = 1;
        this.reviveModal.hide();
        this.subState = 'PLAY';
        this.persist();
      } else if (res === 'not_ended') {
        this.reviveModal.setError('看完视频才能复活哦');
      } else {
        // §9.6：绝不因广告失败而发奖励
        this.reviveModal.setError('广告暂时不可用，请稍后再试');
      }
      this.ctx.markDirty();
    });
  }

  private async prepareSharePoster(): Promise<void> {
    const info = this.buildShareInfo();
    if (!info) {
      this.sharePosterState = 'failed';
      return;
    }
    this.sharePosterState = 'loading';
    this.sharePosterPath = await this.shareManager.createPoster(info);
    this.sharePosterState = this.sharePosterPath ? 'ready' : 'failed';
  }

  private shareCurrent(): void {
    const info = this.buildShareInfo();
    if (!info) {
      toast('当前战绩暂不可分享');
      return;
    }
    if (isDevtools()) {
      toast('开发者工具不支持真实分享，请使用真机调试');
      return;
    }

    // 真机首次点击必须立即响应，不能因为海报还在生成而吞掉操作。
    // 海报未就绪时先分享无图卡片，下一局通常会命中已生成海报。
    if (this.sharePosterState === 'idle' || this.sharePosterState === 'loading') {
      if (this.sharePosterState === 'idle') void this.prepareSharePoster();
      const shared = this.shareManager.share(info);
      if (!shared) toast('当前环境暂不支持分享');
      return;
    }
    const shared = this.shareManager.share(
      info,
      this.sharePosterState === 'ready' ? (this.sharePosterPath ?? undefined) : undefined
    );
    if (!shared) {
      toast('当前环境暂不支持分享');
    }
  }

  private buildShareInfo(): SharePayload | null {
    const payload = this.payload;
    const info = this.winInfo;
    if (!payload || !info) return null;
    return {
      mode: info.mode,
      levelId: payload.level.id,
      bankVersion: payload.bank.version,
      difficultyLabel: info.difficultyLabel,
      elapsedSeconds: info.elapsedSeconds,
      prevBestSeconds: info.prevBestSeconds,
      isNewBest: info.isNewBest,
      streak: info.streak,
    };
  }

  // ==========================================================================
  // 暂停 / 退出
  // ==========================================================================
  private pause(): void {
    if (this.subState !== 'PLAY') return;
    this.timer.pause();
    this.subState = 'PAUSED';
    this.ctx.markDirty();
  }

  private resume(): void {
    if (this.subState !== 'PAUSED') return;
    this.subState = 'PLAY';
    // 恢复后不自动启动计时，等首次操作（§3.3）
    this.ctx.markDirty();
  }

  private exitToHome(): void {
    this.timer.pause();
    this.persist();
    this.payload!.onExit('home');
  }

  // ==========================================================================
  // 存档
  // ==========================================================================
  /** 节流存档：最多每 3 秒写一次，避免频繁 IO */
  private throttledSave(): void {
    const now = Date.now();
    if (now - this.lastSaveAt < 3000) return;
    this.lastSaveAt = now;
    this.persist();
  }

  /** 立即写存档（返回大厅 / onHide / 扣心后调用） */
  private persist(): void {
    const board = this.board;
    const p = this.payload;
    if (!board || !p) return;
    // 已完成盘面不应再写成“可继续”的残局存档。
    if (board.isFull && board.isSolved) return;

    const base = board.toSnapshotBase();
    saveBoard({
      levelId: p.level.id,
      difficulty: p.mode,
      dateStr: p.mode === 'DAILY' ? p.dateStr : undefined,
      size: p.level.size,
      currentGrid: base.currentGrid,
      notesGrid: base.notesGrid,
      elapsedSeconds: this.timer.seconds(),
      heartsLeft: board.hearts,
      freeHintUsed: board.freeHintUsed,
      savedAt: Date.now(),
      challenge:
        p.mode === 'CHALLENGE' && p.opponentSeconds !== undefined
          ? { opponentSeconds: p.opponentSeconds, bankVersion: p.bank.version }
          : undefined,
    });
  }

  private ensureTimerRunning(): void {
    if (!this.timer.running && !this.timer.isCapped) this.timer.start();
  }

  // ==========================================================================
  // 调试信息（供 perf 工具使用）
  // ==========================================================================
  debugState(): { selected: number; hearts: number; elapsed: number; subState: SubState } | null {
    if (!this.board) return null;
    return {
      selected: this.selected,
      hearts: this.board.hearts,
      elapsed: this.timer.seconds(),
      subState: this.subState,
    };
  }
}
