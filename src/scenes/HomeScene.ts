/**
 * 主大厅 —— 对齐规格书 §3.1
 *
 * 布局（规格书只给了「难度 Tab + 每日挑战卡 + 底部双入口」，具体尺寸按 §2 Token 展开）：
 *
 *   ┌─────────────────────────────┐
 *   │  趣玩数独           ⚙  🏆   │  ← 顶部栏
 *   │                             │
 *   │   [入门][简单][中等][困难]   │  ← 难度 Tab
 *   │                             │
 *   │  ┌───────────────────────┐  │
 *   │  │  每日挑战  12月6日     │  │  ← 每日挑战卡
 *   │  │  今日 · 中等            │  │
 *   │  └───────────────────────┘  │
 *   │                             │
 *   │  继续游戏（简单 03:24）      │  ← 继续卡（有存档才显示）
 *   │                             │
 *   │  ┌───────────────────────┐  │
 *   │  │      开始新局          │  │  ← 主按钮
 *   │  └───────────────────────┘  │
 *   └─────────────────────────────┘
 */

import { Scene, type SceneContext } from './Scene';
import type { LevelBank } from '../managers/LevelBank';
import { levelsOf } from '../managers/LevelBank';
import type { Difficulty, UserProfile } from '../managers/Storage';
import { countCleared, loadBoard, loadDailyRecords, loadProfile, saveProfile } from '../managers/Storage';
import { getEntryProgress, ENTRY_TUTORIAL_4X4_COUNT } from '../managers/EntryPlan';
import { getDailyLevel, currentStreak } from '../core/DailyMapper';
import { toast } from '../utils/platform';
import { clear, drawText, fillCircle, fillRoundRect, measureText } from '../ui/draw';
import { drawButton, drawCard, onColor, withAlpha } from '../ui/components';
import { drawIcon } from '../ui/icons';
import { SettingsModal, type SettingsAction } from '../ui/SettingsModal';
import { RankModal, type RankAction } from '../ui/RankModal';
import { getTheme, type ThemeId } from '../ui/theme';
import { RADIUS, FONT, SPACING } from '../utils/layout';
import { formatTime, todayStr } from '../utils/time';
import { IS_DEV } from '../utils/platform';

export interface HomePayload {
  bank: LevelBank;
  onStartNew: (d: Difficulty) => void;
  onContinue: (d: Difficulty) => void;
  onDaily: () => void;
  onUnlockTheme: (theme: ThemeId) => Promise<boolean>;
}

interface HitArea {
  kind: 'tab' | 'daily' | 'continue' | 'start' | 'settings' | 'rank';
  difficulty?: Difficulty;
  rect: { x: number; y: number; w: number; h: number };
}

const TABS: Array<{ id: Difficulty; label: string }> = [
  { id: 'ENTRY', label: '入门教学' },
  { id: 'EASY', label: '简单' },
  { id: 'MEDIUM', label: '中等' },
  { id: 'HARD', label: '困难' },
];

const DIFFICULTY_META: Record<
  Difficulty,
  { label: string; shape: string; technique: string; duration: string }
> = {
  ENTRY: { label: '入门', shape: '4×4 / 6×6', technique: 'L1-L2', duration: '约 30 秒-1 分钟' },
  EASY: { label: '简单', shape: '9×9', technique: 'L1-L2', duration: '约 1-3 分钟' },
  MEDIUM: { label: '中等', shape: '9×9', technique: 'L3-L4', duration: '约 3-8 分钟' },
  HARD: { label: '困难', shape: '9×9', technique: 'L5', duration: '约 8-20 分钟' },
};

export class HomeScene extends Scene {
  private bank: LevelBank | null = null;
  private profile: UserProfile | null = null;
  private activeTab: Difficulty = 'ENTRY';
  private tabInitialized = false;
  /** 教学刚完成时自动切到 EASY 一次；之后尊重玩家手动切回入门的选择 */
  private tutorialDoneTabApplied = false;
  private hits: HitArea[] = [];
  private payload: HomePayload | null = null;
  private settingsModal = new SettingsModal();
  private rankModal = new RankModal();

  constructor(ctx: SceneContext) {
    super('HOME', ctx);
  }

  onEnter(payload?: unknown): void {
    this.payload = payload as HomePayload;
    this.bank = this.payload.bank;
    this.profile = loadProfile();
    const entry = getEntryProgress(this.bank, this.profile);
    if (!this.tabInitialized) {
      this.activeTab = entry.tutorialDone ? 'EASY' : 'ENTRY';
      this.tabInitialized = true;
      this.tutorialDoneTabApplied = entry.tutorialDone;
    } else if (entry.tutorialDone && !this.tutorialDoneTabApplied) {
      this.activeTab = 'EASY';
      this.tutorialDoneTabApplied = true;
    }
    this.settingsModal.hide();
    this.rankModal.hide();
    this.ctx.markDirty();
  }

  onExit(): void {
    this.settingsModal.hide();
    this.rankModal.hide();
  }

  onTick(): void {
    if (this.rankModal.needsRefresh) this.ctx.markDirty();
  }

  draw(): void {
    const { ctx, layout } = this.ctx;
    const { screenW, screenH, safeTop } = layout;
    const theme = getTheme(this.profile?.currentTheme ?? 'paper');
    const accent = theme.textUser;
    const entryProgress =
      this.bank && this.profile ? getEntryProgress(this.bank, this.profile) : null;
    this.hits = [];

    clear(ctx, screenW, screenH, theme.bg);

    // ---- 顶部栏 ----
    const markSize = 40;
    const markY = safeTop + 16;
    fillRoundRect(ctx, 24, markY, markSize, markSize, 12, accent);
    drawIcon(ctx, 'grid', 24 + markSize / 2, markY + markSize / 2, 20, onColor(accent));

    const titleX = 24 + markSize + 12;
    drawText(ctx, '趣玩数独', titleX, markY + 11, {
      size: 24,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });
    drawText(ctx, '每天一道 · 保持专注', titleX, markY + 31, {
      size: FONT.xs,
      color: withAlpha(theme.textGiven, 0.56),
      baseline: 'middle',
    });

    const settingsRect = { x: screenW - 56, y: markY + 2, w: 44, h: 44 };
    drawIcon(ctx, 'settings', settingsRect.x + 22, settingsRect.y + 22, 20, withAlpha(theme.textGiven, 0.68));
    this.hits.push({ kind: 'settings', rect: settingsRect });
    const rankRect = { x: screenW - 100, y: markY + 2, w: 44, h: 44 };
    drawIcon(ctx, 'trophy', rankRect.x + 22, rankRect.y + 22, 20, withAlpha(theme.textGiven, 0.68));
    this.hits.push({ kind: 'rank', rect: rankRect });

    if (IS_DEV) {
      const devLabel = entryProgress
        ? entryProgress.tutorialDone
          ? 'DEV · 练习'
          : `DEV · ${entryProgress.stage === '4x4' ? '4×4' : '6×6'}`
        : 'DEV';
      const badgeW = Math.max(52, Math.ceil(measureText(ctx, devLabel, 10, 'bold')) + 16);
      const badgeX = screenW - 24 - badgeW;
      fillRoundRect(ctx, badgeX, markY + 42, badgeW, 20, 10, withAlpha(accent, 0.13));
      drawText(ctx, devLabel, badgeX + badgeW / 2, markY + 52, {
        size: 10,
        color: accent,
        weight: 'bold',
        align: 'center',
        baseline: 'middle',
      });
    }

    // ---- 难度 Tab ----
    const tabY = markY + markSize + SPACING[4];
    const tabH = 40;
    const trackX = 24;
    const trackW = screenW - 48;
    const trackH = 48;
    const trackRect = { x: trackX, y: tabY, w: trackW, h: trackH };
    drawCard(ctx, trackRect, theme, {
      radius: RADIUS.lg,
      fill: withAlpha(theme.lineBold, theme.id === 'dark' ? 0.16 : 0.08),
      shadow: false,
    });

    const tabGap = 4;
    const tabPad = 4;
    const tabW = (trackW - tabPad * 2 - tabGap * 3) / 4;
    for (let i = 0; i < TABS.length; i++) {
      const t = TABS[i];
      const x = trackX + tabPad + i * (tabW + tabGap);
      const active = t.id === this.activeTab;
      const rect = { x, y: tabY + tabPad, w: tabW, h: tabH };
      // 4×4 教学未完成前，「简单」档显示为未解锁（但仍可点，点了给提示）
      const locked = t.id === 'EASY' && !(entryProgress?.easyUnlocked ?? true);
      if (active) {
        ctx.save();
        ctx.shadowColor = withAlpha(accent, 0.22);
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;
        fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS.md, accent);
        ctx.restore();
      }
      const label = locked ? `${t.label} 🔒` : t.label;
      drawText(ctx, label, x + tabW / 2, rect.y + rect.h / 2, {
        size: FONT.sm,
        color: active ? onColor(accent) : withAlpha(theme.textGiven, locked ? 0.4 : 0.62),
        weight: active ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
        maxWidth: tabW - 4,
      });
      this.hits.push({
        kind: 'tab',
        difficulty: t.id,
        rect: { x: trackX + tabPad + i * (tabW + tabGap), y: tabY, w: tabW, h: trackH },
      });
    }

    // ---- 当前难度的进度 ----
    const d = this.activeTab;
    const meta = DIFFICULTY_META[d];
    const currentEntry = d === 'ENTRY' ? entryProgress : null;
    const total = currentEntry
      ? currentEntry.tutorialDone
        ? currentEntry.practiceTotal
        : currentEntry.tutorialTotal
      : this.bank
        ? levelsOf(this.bank, d).length
        : 0;
    const done = currentEntry
      ? currentEntry.tutorialDone
        ? currentEntry.practiceCleared
        : currentEntry.tutorialCleared
      : this.profile
        ? countCleared(this.profile, d)
        : 0;
    const best = this.profile?.bestTimes[d] ?? 0;
    const metaY = tabY + trackH + 20;

    const metaLine = currentEntry
      ? currentEntry.tutorialDone
        ? '4×4 / 6×6 · 自由练习'
        : `${currentEntry.stageLabel} · 第 ${currentEntry.stageCleared + 1} 关`
      : `${meta.shape} · ${meta.duration}`;
    const metaRight = currentEntry
      ? currentEntry.tutorialDone
        ? `练习 ${currentEntry.practiceCleared}/${currentEntry.practiceTotal}`
        : `总教学 ${currentEntry.tutorialCleared}/${currentEntry.tutorialTotal}`
      : `技巧 ${meta.technique}`;

    drawText(ctx, metaLine, 24, metaY, {
      size: FONT.xs,
      color: theme.lineBold,
      baseline: 'middle',
    });
    drawText(ctx, metaRight, screenW - 24, metaY, {
      size: FONT.xs,
      color: accent,
      weight: 'bold',
      align: 'right',
      baseline: 'middle',
    });

    const infoY = metaY + 22;
    const progressLabel = currentEntry
      ? currentEntry.tutorialDone
        ? `已练习 ${done} / ${total}`
        : `教学完成 ${done} / ${total}`
      : `已通关 ${done} / ${total}`;
    drawText(ctx, progressLabel, 24, infoY, {
      size: FONT.sm,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });
    drawText(ctx, best > 0 ? `最快 ${formatTime(best)}` : '暂无最佳', screenW - 24, infoY, {
      size: FONT.xs,
      color: best > 0 ? theme.lineBold : withAlpha(theme.lineBold, 0.66),
      align: 'right',
      baseline: 'middle',
    });
    const progressY = infoY + 14;
    fillRoundRect(ctx, 24, progressY, screenW - 48, 4, 2, withAlpha(theme.lineBold, 0.14));
    if (total > 0 && done > 0) {
      fillRoundRect(ctx, 24, progressY, (screenW - 48) * Math.min(1, done / total), 4, 2, accent);
    }

    // ---- 每日挑战卡 ----
    const dailyY = progressY + SPACING[4];
    const dailyH = 104;
    const dailyRect = { x: 24, y: dailyY, w: screenW - 48, h: dailyH };
    drawCard(ctx, dailyRect, theme, { radius: RADIUS.lg });
    fillRoundRect(ctx, dailyRect.x + 1, dailyY + 16, 4, dailyH - 32, 2, accent);

    drawText(ctx, '每日挑战', dailyRect.x + 22, dailyY + 30, {
      size: FONT.lg - 1,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });

    const today = todayStr();
    const [, month, day] = today.split('-');
    const dateLabel = `${Number(month)}月${Number(day)}日`;
    const chipW = 82;
    const chipH = 28;
    const chipX = dailyRect.x + dailyRect.w - chipW - 16;
    fillRoundRect(ctx, chipX, dailyY + 16, chipW, chipH, 999, withAlpha(accent, 0.13));
    drawText(ctx, dateLabel, chipX + chipW / 2, dailyY + 30, {
      size: FONT.xs,
      color: accent,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    // 连续天数 + 今日状态：这是留存的核心反馈，不能只藏在分享海报里
    const dailyRec = loadDailyRecords();
    const streak = currentStreak(dailyRec, today);
    const doneToday = dailyRec.completedDates.includes(today);
    const dailyLocked = entryProgress ? !entryProgress.tutorialDone : false;
    const todayDiff = this.bank
      ? getDailyLevel(this.bank, today)
      : null;

    const statusText = dailyLocked
      ? '完成入门教学后解锁'
      : doneToday
        ? '今日已完成 ✓'
        : streak > 0
          ? `别断签 · 已连续 ${streak} 天`
          : '今天还没挑战';
    drawText(ctx, statusText, dailyRect.x + 22, dailyY + 61, {
      size: FONT.xs,
      color: !dailyLocked && (doneToday || streak > 0) ? accent : theme.lineBold,
      weight: !dailyLocked && (doneToday || streak > 0) ? 'bold' : 'normal',
      baseline: 'middle',
    });

    // 右侧难度徽标：让玩家点之前就知道今天是什么难度
    if (todayDiff) {
      const diffLabel = dailyLocked ? '未解锁' : doneToday ? '已通关' : todayDiff.difficultyLabel;
      const badgeW = Math.ceil(measureText(ctx, diffLabel, FONT.xs, 'bold')) + 20;
      const badgeX = dailyRect.x + dailyRect.w - badgeW - 16;
      fillRoundRect(ctx, badgeX, dailyY + 48, badgeW, 24, 999, withAlpha(theme.lineBold, 0.1));
      drawText(ctx, diffLabel, badgeX + badgeW / 2, dailyY + 60, {
        size: FONT.xs,
        color: theme.lineBold,
        weight: 'bold',
        align: 'center',
        baseline: 'middle',
      });
    }

    drawText(ctx, dailyLocked ? '继续教学' : doneToday ? '看看今日成绩' : '去挑战', dailyRect.x + 22, dailyY + 84, {
      size: FONT.xs,
      color: accent,
      weight: 'bold',
      baseline: 'middle',
    });
    drawIcon(ctx, 'forward', dailyRect.x + 62, dailyY + 84, 14, accent);
    this.hits.push({ kind: 'daily', rect: dailyRect });

    // ---- 继续游戏卡（有存档才显示）----
    const saved = loadBoard(d);
    let nextY = dailyY + dailyH + SPACING[4];
    if (saved) {
      const contH = 76;
      const contRect = { x: 24, y: nextY, w: screenW - 48, h: contH };
      drawCard(ctx, contRect, theme, { radius: RADIUS.md });
      fillCircle(ctx, contRect.x + 36, nextY + contH / 2, 18, withAlpha(accent, 0.13));
      drawIcon(ctx, 'play', contRect.x + 37, nextY + contH / 2, 16, accent);

      drawText(ctx, '继续游戏', contRect.x + 64, nextY + 27, {
        size: FONT.md,
        color: theme.textGiven,
        weight: 'bold',
        baseline: 'middle',
      });
      const showsHearts = d === 'MEDIUM' || d === 'HARD';
      const meta = `${saved.levelId}  ·  ${formatTime(saved.elapsedSeconds)}${showsHearts ? `  ·  ♥${saved.heartsLeft}` : ''}`;
      drawText(ctx, meta, contRect.x + 64, nextY + 49, {
        size: FONT.xs,
        color: theme.lineBold,
        baseline: 'middle',
      });
      drawIcon(ctx, 'forward', contRect.x + contRect.w - 24, nextY + contH / 2, 16, theme.lineBold);
      this.hits.push({ kind: 'continue', difficulty: d, rect: contRect });
      nextY += contH + SPACING[3];
    }

    // ---- 新手路线提示（教学未完成时显示，给「还要多久」的确定感）----
    if (entryProgress && !entryProgress.tutorialDone) {
      const hintRect = { x: 24, y: nextY, w: screenW - 48, h: 44 };
      fillRoundRect(ctx, hintRect.x, hintRect.y, hintRect.w, hintRect.h, RADIUS.md, withAlpha(accent, 0.08));
      drawText(
        ctx,
        `先完成 ${entryProgress.tutorialTotal} 关入门教学，第 ${entryProgress.tutorialCleared + 1} 关进行中`,
        hintRect.x + 14,
        hintRect.y + hintRect.h / 2,
        {
          size: FONT.xs,
          color: accent,
          baseline: 'middle',
          maxWidth: hintRect.w - 28,
        }
      );
      nextY += hintRect.h + SPACING[3];
    }

    // ---- 开始新局（主按钮，贴底）----
    const btnH = 56;
    const btnY = screenH - layout.safeBottom - btnH - 24;
    const btnRect = { x: 24, y: btnY, w: screenW - 48, h: btnH };
    const startLabel = currentEntry
      ? currentEntry.tutorialDone
        ? '开始入门练习'
        : currentEntry.tutorialCleared === 0
          ? '开始入门教学'
          : `继续入门教学 · ${currentEntry.stage === '4x4' ? '4×4' : '6×6'}`
      : saved
        ? `换一局 · ${meta.label}`
        : `开始新局 · ${meta.label}`;
    drawButton(ctx, btnRect, startLabel, theme, {
      variant: 'primary',
      icon: 'play',
      radius: RADIUS.md,
    });
    this.hits.push({ kind: 'start', difficulty: d, rect: btnRect });

    if (this.settingsModal.isVisible) this.settingsModal.draw(ctx, layout, theme);
    if (this.rankModal.isVisible) this.rankModal.draw(ctx, layout, theme);
  }

  onTouchStart(x: number, y: number): boolean {
    if (this.settingsModal.isVisible) {
      const action = this.settingsModal.hitTest(x, y);
      if (action) this.handleSettings(action);
      return true;
    }
    if (this.rankModal.isVisible) {
      const action = this.rankModal.hitTest(x, y);
      if (action) this.handleRank(action);
      return true;
    }
    // 逆序遍历，后画的在上层
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (x >= h.rect.x && x <= h.rect.x + h.rect.w && y >= h.rect.y && y <= h.rect.y + h.rect.h) {
        this.handle(h);
        return true;
      }
    }
    return false;
  }

  private handle(h: HitArea): void {
    this.ctx.audio.play('tap');
    switch (h.kind) {
      case 'tab':
        if (h.difficulty && h.difficulty !== this.activeTab) {
          // 简单档未解锁：引导回入门教学，而不是让玩家撞一个空列表
          const entry = this.bank && this.profile ? getEntryProgress(this.bank, this.profile) : null;
          if (h.difficulty === 'EASY' && entry && !entry.easyUnlocked) {
            toast(`先完成 4×4 的 ${ENTRY_TUTORIAL_4X4_COUNT} 关教学，就能玩简单难度`);
            break;
          }
          this.activeTab = h.difficulty;
          this.ctx.markDirty();
        }
        break;
      case 'daily':
        if (this.bank && this.profile) {
          const entry = getEntryProgress(this.bank, this.profile);
          if (!entry.tutorialDone) {
            toast(`先完成 ${entry.tutorialTotal} 关入门教学，再挑战每日题目`);
            break;
          }
        }
        this.payload?.onDaily();
        break;
      case 'continue':
        if (h.difficulty) this.payload?.onContinue(h.difficulty);
        break;
      case 'start':
        if (h.difficulty) this.payload?.onStartNew(h.difficulty);
        break;
      case 'settings':
        if (this.profile) {
          this.rankModal.hide();
          this.settingsModal.show(this.profile);
          this.ctx.markDirty();
        }
        break;
      case 'rank':
        this.settingsModal.hide();
        this.rankModal.show();
        this.ctx.markDirty();
        break;
    }
  }

  private handleSettings(action: SettingsAction): void {
    const profile = this.profile;
    if (!profile) return;
    this.ctx.audio.play('tap');

    switch (action.type) {
      case 'close':
        this.settingsModal.hide();
        break;
      case 'toggleSound':
        profile.soundOn = !profile.soundOn;
        saveProfile(profile);
        this.ctx.audio.setSoundEnabled(profile.soundOn);
        if (profile.soundOn) this.ctx.audio.play('tap');
        this.settingsModal.updateProfile(profile);
        break;
      case 'toggleVibrate':
        profile.vibrateOn = !profile.vibrateOn;
        saveProfile(profile);
        this.ctx.audio.setVibrationEnabled(profile.vibrateOn);
        if (profile.vibrateOn) this.ctx.audio.vibrate('light');
        this.settingsModal.updateProfile(profile);
        break;
      case 'theme':
        if (profile.unlockedThemes.includes(action.theme)) {
          profile.currentTheme = action.theme;
          saveProfile(profile);
          this.settingsModal.updateProfile(profile);
        } else {
          void this.unlockTheme(action.theme);
        }
        break;
    }
    this.ctx.markDirty();
  }

  private async unlockTheme(theme: ThemeId): Promise<void> {
    if (!this.payload) return;
    const unlocked = await this.payload.onUnlockTheme(theme);
    if (!unlocked) return;
    const profile = loadProfile();
    profile.currentTheme = theme;
    saveProfile(profile);
    this.profile = profile;
    this.settingsModal.updateProfile(profile);
    this.ctx.markDirty();
  }

  private handleRank(action: RankAction): void {
    this.ctx.audio.play('tap');
    if (action.type === 'close') {
      this.rankModal.hide();
    } else {
      this.rankModal.setTab(action.tab);
    }
    this.ctx.markDirty();
  }

  /** 供回归测试确认默认页签切换；不参与玩法 */
  debugActiveTab(): Difficulty {
    return this.activeTab;
  }
}
