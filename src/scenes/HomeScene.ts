/**
 * 主大厅 —— 对齐规格书 §3.1
 *
 * 布局按「今日状态 → 难度选择 → 每日主任务 → 续玩/教学路线」展开：
 *
 *   ┌─────────────────────────────┐
 *   │  趣玩数独           ⚙  🏆   │  ← 顶部栏
 *   │  连续天数 · 通关数 · 今日   │  ← 今日状态
 *   │   [入门][简单][中等][困难]   │  ← 难度 Tab
 *   │  ┌───────────────────────┐  │
 *   │  │  每日挑战    今日任务  │  │  ← 主任务
 *   │  │  中等         去挑战 →  │  │
 *   │  └───────────────────────┘  │
 *   │  继续游戏（EASY_001 03:24） │  ← 有存档才显示
 *   │  入门路线 ● ● ○ ○ ○ ○       │  ← 教学未完成才显示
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
import { getEntryProgress } from '../managers/EntryPlan';
import { getDailyLevel, currentStreak } from '../core/DailyMapper';
import { clear, drawText, fillCircle, fillRoundRect, line, measureText } from '../ui/draw';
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
  kind: 'tab' | 'daily' | 'continue' | 'route' | 'start' | 'settings' | 'rank';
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
    // 极淡的数独网格让纸张背景有结构，但不抢内容层级
    for (let x = 16; x < screenW; x += 32) {
      line(ctx, x, safeTop, x, screenH, withAlpha(theme.lineBold, 0.035), 1);
    }
    for (let y = safeTop + 16; y < screenH; y += 32) {
      line(ctx, 0, y, screenW, y, withAlpha(theme.lineBold, 0.035), 1);
    }

    const today = todayStr();
    const dailyRec = loadDailyRecords();
    const streak = currentStreak(dailyRec, today);
    const doneToday = dailyRec.completedDates.includes(today);
    const todayDiff = this.bank ? getDailyLevel(this.bank, today) : null;
    const totalCleared = this.profile?.totalCleared ?? 0;
    const progressByDifficulty = {} as Record<Difficulty, { done: number; total: number }>;
    for (const tab of TABS) {
      if (tab.id === 'ENTRY') {
        progressByDifficulty.ENTRY = entryProgress
          ? entryProgress.tutorialDone
            ? { done: entryProgress.practiceCleared, total: entryProgress.practiceTotal }
            : { done: entryProgress.tutorialCleared, total: entryProgress.tutorialTotal }
          : { done: 0, total: 0 };
      } else {
        progressByDifficulty[tab.id] = {
          done: this.profile ? countCleared(this.profile, tab.id) : 0,
          total: this.bank ? levelsOf(this.bank, tab.id).length : 0,
        };
      }
    }
    const btnH = 56;
    const btnY = screenH - layout.safeBottom - btnH - 24;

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

    // ---- 今日状态条：一组轻量信息，而不是三张独立卡片 ----
    const statsY = markY + markSize + (IS_DEV ? 30 : 10);
    const statsH = 40;
    const statsRect = { x: 24, y: statsY, w: screenW - 48, h: statsH };
    drawCard(ctx, statsRect, theme, {
      radius: RADIUS.md,
      fill: withAlpha(theme.surface, theme.id === 'dark' ? 0.82 : 0.58),
      shadow: false,
    });
    const headerStats = [
      { icon: 'spark' as const, text: `连续 ${streak} 天` },
      { icon: 'trophy' as const, text: `通关 ${totalCleared}` },
      { icon: (doneToday ? 'check' : 'play') as 'check' | 'play', text: doneToday ? '今日完成' : '今日待挑战' },
    ];
    const statW = statsRect.w / headerStats.length;
    for (let i = 0; i < headerStats.length; i++) {
      const item = headerStats[i];
      const x = statsRect.x + statW * i;
      if (i > 0) {
        line(ctx, x, statsY + 10, x, statsY + statsH - 10, withAlpha(theme.lineBold, 0.12), 1);
      }
      drawIcon(ctx, item.icon, x + 18, statsY + statsH / 2, 13, accent);
      drawText(ctx, item.text, x + 31, statsY + statsH / 2, {
        size: 11,
        color: i === 2 && doneToday ? accent : theme.textGiven,
        weight: i === 2 && doneToday ? 'bold' : 'normal',
        baseline: 'middle',
        maxWidth: statW - 37,
      });
    }

    // ---- 难度 Tab ----
    const tabY = statsY + statsH + SPACING[3];
    const tabH = 42;
    const trackX = 24;
    const trackW = screenW - 48;
    const trackH = 52;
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
      if (active) {
        ctx.save();
        ctx.shadowColor = withAlpha(accent, 0.22);
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;
        fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS.md, accent);
        ctx.restore();
      }
      drawText(ctx, t.label, x + tabW / 2, rect.y + 15, {
        size: 13,
        color: active ? onColor(accent) : withAlpha(theme.textGiven, 0.62),
        weight: active ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
        maxWidth: tabW - 4,
      });
      const p = progressByDifficulty[t.id];
      drawText(ctx, `${p.done}/${p.total}`, x + tabW / 2, rect.y + 31, {
        size: 9,
        color: active ? withAlpha(onColor(accent), 0.74) : withAlpha(theme.lineBold, 0.76),
        weight: active ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
        maxWidth: tabW - 6,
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
    const total = progressByDifficulty[d].total;
    const done = progressByDifficulty[d].done;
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

    // ---- 每日挑战：大厅的今日主任务 ----
    const dailyY = progressY + SPACING[4];
    const dailyH = 126;
    const dailyRect = { x: 24, y: dailyY, w: screenW - 48, h: dailyH };
    drawCard(ctx, dailyRect, theme, { radius: RADIUS.lg });
    fillRoundRect(ctx, dailyRect.x + 1, dailyY + 14, 5, dailyH - 28, 2.5, accent);

    const dailyLocked = entryProgress ? !entryProgress.tutorialDone : false;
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

    fillCircle(ctx, dailyRect.x + 34, dailyY + 54, 17, withAlpha(accent, 0.12));
    drawIcon(
      ctx,
      doneToday ? 'check' : 'spark',
      dailyRect.x + 34,
      dailyY + 54,
      17,
      accent
    );
    drawText(ctx, '今日任务', dailyRect.x + 58, dailyY + 37, {
      size: 10,
      color: accent,
      weight: 'bold',
      baseline: 'middle',
    });
    drawText(ctx, '每日挑战', dailyRect.x + 58, dailyY + 58, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });

    const statusText = dailyLocked
      ? '完成入门教学后解锁'
      : doneToday
        ? '今日已完成 ✓'
        : streak > 0
          ? `别断签 · 已连续 ${streak} 天`
          : '今天还没挑战';
    drawText(ctx, statusText, dailyRect.x + 22, dailyY + 82, {
      size: FONT.xs,
      color: !dailyLocked && (doneToday || streak > 0) ? accent : theme.lineBold,
      weight: !dailyLocked && (doneToday || streak > 0) ? 'bold' : 'normal',
      baseline: 'middle',
      maxWidth: dailyRect.w - 44,
    });

    // 左下难度徽标 + 右下明确行动按钮，整张卡仍可点击
    if (todayDiff) {
      const diffLabel = dailyLocked ? '未解锁' : doneToday ? '已通关' : todayDiff.difficultyLabel;
      const badgeW = Math.ceil(measureText(ctx, diffLabel, 10, 'bold')) + 18;
      const badgeX = dailyRect.x + 22;
      fillRoundRect(ctx, badgeX, dailyY + 96, badgeW, 22, 999, withAlpha(theme.lineBold, 0.1));
      drawText(ctx, diffLabel, badgeX + badgeW / 2, dailyY + 107, {
        size: 10,
        color: theme.lineBold,
        weight: 'bold',
        align: 'center',
        baseline: 'middle',
      });
    }

    const dailyAction = dailyLocked ? '继续教学' : doneToday ? '查看成绩' : '去挑战';
    const actionW = 96;
    const actionX = dailyRect.x + dailyRect.w - actionW - 16;
    const actionY = dailyY + 92;
    fillRoundRect(ctx, actionX, actionY, actionW, 28, 999, accent);
    drawText(ctx, dailyAction, actionX + 42, actionY + 14, {
      size: 11,
      color: onColor(accent),
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawIcon(ctx, 'forward', actionX + 78, actionY + 14, 13, onColor(accent));

    // 热区按锁定状态区分：
    //   锁定态 → 只有 CTA 可点。整卡可点会让玩家从卡面任意位置一按就被拉进
    //            入门教学，与「每日挑战」这个标题承诺的动作不符。
    //   解锁态 → 整卡可点。此时动作就是「去挑战 / 查看成绩」，和标题一致，
    //            也给主入口留出足够大的点击区域。
    //
    // 锁定态视觉仍是 96×28，热区四周各扩 12/8px 到 120×44，
    // 满足 §2.4「最小热区 44×44」。
    this.hits.push({
      kind: 'daily',
      rect: dailyLocked
        ? { x: actionX - 12, y: actionY - 8, w: actionW + 24, h: 44 }
        : dailyRect,
    });

    // ---- 继续游戏卡（有存档才显示）----
    const saved = loadBoard(d);
    let nextY = dailyY + dailyH + SPACING[4];
    if (saved) {
      const contH = 64;
      const contRect = { x: 24, y: nextY, w: screenW - 48, h: contH };
      drawCard(ctx, contRect, theme, { radius: RADIUS.md, shadow: false });
      fillCircle(ctx, contRect.x + 28, nextY + contH / 2, 15, withAlpha(accent, 0.13));
      drawIcon(ctx, 'play', contRect.x + 29, nextY + contH / 2, 14, accent);

      drawText(ctx, '继续游戏', contRect.x + 52, nextY + 23, {
        size: FONT.sm,
        color: theme.textGiven,
        weight: 'bold',
        baseline: 'middle',
      });
      const showsHearts = d === 'MEDIUM' || d === 'HARD';
      const meta = `${saved.levelId}  ·  ${formatTime(saved.elapsedSeconds)}${showsHearts ? `  ·  ♥${saved.heartsLeft}` : ''}`;
      drawText(ctx, meta, contRect.x + 52, nextY + 43, {
        size: FONT.xs,
        color: theme.lineBold,
        baseline: 'middle',
        maxWidth: contRect.w - 92,
      });
      drawText(ctx, '继续', contRect.x + contRect.w - 38, nextY + contH / 2, {
        size: 11,
        color: accent,
        weight: 'bold',
        align: 'right',
        baseline: 'middle',
      });
      drawIcon(ctx, 'forward', contRect.x + contRect.w - 18, nextY + contH / 2, 13, accent);
      this.hits.push({ kind: 'continue', difficulty: d, rect: contRect });
      nextY += contH + SPACING[3];
    }

    // ---- 新手推荐路线（不锁难度，只给默认路径与进度）----
    const routeH = 56;
    if (entryProgress && !entryProgress.tutorialDone && nextY + routeH <= btnY - 4) {
      const routeRect = { x: 24, y: nextY, w: screenW - 48, h: routeH };
      drawCard(ctx, routeRect, theme, {
        radius: RADIUS.md,
        fill: withAlpha(accent, 0.07),
        shadow: false,
        border: false,
      });
      drawText(ctx, '入门路线', routeRect.x + 14, routeRect.y + 15, {
        size: 11,
        color: accent,
        weight: 'bold',
        baseline: 'middle',
      });
      drawText(
        ctx,
        `${entryProgress.tutorialCleared}/${entryProgress.tutorialTotal} 关`,
        routeRect.x + routeRect.w - 14,
        routeRect.y + 15,
        {
          size: 10,
          color: theme.lineBold,
          align: 'right',
          baseline: 'middle',
        }
      );

      const startX = routeRect.x + 22;
      const endX = routeRect.x + routeRect.w - 22;
      const nodeY = routeRect.y + 38;
      const nodeGap = (endX - startX) / 5;
      line(ctx, startX, nodeY, endX, nodeY, withAlpha(theme.lineBold, 0.22), 2);
      for (let i = 0; i < 6; i++) {
        const nodeX = startX + nodeGap * i;
        const completed = entryProgress.tutorialCleared >= (i + 1) * 2;
        const current = !completed && entryProgress.tutorialCleared >= i * 2;
        if (completed) {
          fillCircle(ctx, nodeX, nodeY, 9, accent);
          drawIcon(ctx, 'check', nodeX, nodeY, 11, onColor(accent));
        } else {
          fillCircle(
            ctx,
            nodeX,
            nodeY,
            9,
            current ? withAlpha(accent, 0.2) : withAlpha(theme.surface, 0.92)
          );
          if (current) {
            ctx.strokeStyle = accent;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(nodeX, nodeY, 9, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            drawText(ctx, String(i + 1), nodeX, nodeY + 0.5, {
              size: 9,
              color: withAlpha(theme.lineBold, 0.7),
              weight: 'bold',
              align: 'center',
              baseline: 'middle',
            });
          }
        }
      }
      this.hits.push({ kind: 'route', rect: routeRect });
      nextY += routeH + SPACING[3];
    }

    // ---- 开始新局（主按钮，贴底）----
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
          this.activeTab = h.difficulty;
          this.ctx.markDirty();
        }
        break;
      case 'daily':
        if (this.bank && this.profile) {
          const entry = getEntryProgress(this.bank, this.profile);
          if (!entry.tutorialDone) {
            this.continueTutorial();
            break;
          }
        }
        this.payload?.onDaily();
        break;
      case 'continue':
        if (h.difficulty) this.payload?.onContinue(h.difficulty);
        break;
      case 'route':
        this.continueTutorial();
        break;
      case 'start':
        // 入门教学线：按钮文案是「继续入门教学」，就必须真的续玩。
        // 原来无条件走 onStartNew → startNew 会挑一道新题并覆盖存档，
        // 玩家点「继续」反而丢了进行中的盘面；而同一动作在每日卡里
        // 走的是 continueTutorial（有存档就续玩），两处行为不一致。
        if (h.difficulty === 'ENTRY') {
          const entry = this.bank && this.profile ? getEntryProgress(this.bank, this.profile) : null;
          if (entry && !entry.tutorialDone) {
            this.continueTutorial();
            break;
          }
        }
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

  private continueTutorial(): void {
    if (loadBoard('ENTRY')) {
      this.payload?.onContinue('ENTRY');
    } else {
      this.payload?.onStartNew('ENTRY');
    }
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

  /** 供回归测试触发难度页签；不参与真实触摸坐标计算 */
  debugTapTab(difficulty: Difficulty): void {
    const hit = this.hits.find(
      (item) => item.kind === 'tab' && item.difficulty === difficulty
    );
    if (hit) this.handle(hit);
  }

  /** 供回归测试触发每日挑战卡；教学未完成时应进入入门教学 */
  debugTapDaily(): void {
    const hit = this.hits.find((item) => item.kind === 'daily');
    if (hit) this.handle(hit);
  }

  /** 供冒烟测试：点底部主按钮（走命中测试，验证热区而不只是逻辑） */
  debugTapStart(): void {
    const hit = this.hits.find((item) => item.kind === 'start');
    if (hit) this.handle(hit);
  }

  /** 供冒烟测试：读取某类热区的实际矩形，验证热区范围 */
  debugHitRect(kind: HitArea['kind']): { x: number; y: number; w: number; h: number } | null {
    const hit = this.hits.find((item) => item.kind === kind);
    return hit ? { ...hit.rect } : null;
  }
}
