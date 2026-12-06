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
import { countCleared, loadBoard, loadProfile } from '../managers/Storage';
import { clear, drawText, fillRoundRect } from '../ui/draw';
import { getTheme } from '../ui/theme';
import { RADIUS, FONT, SPACING } from '../utils/layout';
import { formatTime, todayStr } from '../utils/time';

export interface HomePayload {
  bank: LevelBank;
  onStartNew: (d: Difficulty) => void;
  onContinue: (d: Difficulty) => void;
  onDaily: () => void;
}

interface HitArea {
  kind: 'tab' | 'daily' | 'continue' | 'start';
  difficulty?: Difficulty;
  rect: { x: number; y: number; w: number; h: number };
}

const TABS: Array<{ id: Difficulty; label: string }> = [
  { id: 'ENTRY', label: '入门' },
  { id: 'EASY', label: '简单' },
  { id: 'MEDIUM', label: '中等' },
  { id: 'HARD', label: '困难' },
];

export class HomeScene extends Scene {
  private bank: LevelBank | null = null;
  private profile: UserProfile | null = null;
  private activeTab: Difficulty = 'EASY';
  private hits: HitArea[] = [];
  private payload: HomePayload | null = null;

  constructor(ctx: SceneContext) {
    super('HOME', ctx);
  }

  onEnter(payload?: unknown): void {
    this.payload = payload as HomePayload;
    this.bank = this.payload.bank;
    this.profile = loadProfile();
    this.ctx.markDirty();
  }

  draw(): void {
    const { ctx, layout } = this.ctx;
    const { screenW, screenH, safeTop } = layout;
    const theme = getTheme(this.profile?.currentTheme ?? 'paper');
    this.hits = [];

    clear(ctx, screenW, screenH, theme.bg);

    // ---- 顶部栏 ----
    const titleY = safeTop + 44;
    drawText(ctx, '趣玩数独', 24, titleY, {
      size: 24,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });

    // ---- 难度 Tab ----
    const tabY = titleY + 48;
    const tabH = 40;
    const tabGap = SPACING[2];
    const tabW = (screenW - 48 - tabGap * 3) / 4;
    for (let i = 0; i < TABS.length; i++) {
      const t = TABS[i];
      const x = 24 + i * (tabW + tabGap);
      const active = t.id === this.activeTab;
      const rect = { x, y: tabY, w: tabW, h: tabH };
      if (active) {
        fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS.md, theme.btn);
      }
      drawText(ctx, t.label, x + tabW / 2, tabY + tabH / 2, {
        size: FONT.md,
        color: active ? theme.textGiven : theme.lineBold,
        weight: active ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
      });
      this.hits.push({ kind: 'tab', difficulty: t.id, rect });
    }

    // ---- 当前难度的进度 ----
    const d = this.activeTab;
    const total = this.bank ? levelsOf(this.bank, d).length : 0;
    const done = this.profile ? countCleared(this.profile, d) : 0;
    const best = this.profile?.bestTimes[d] ?? 0;
    const infoY = tabY + tabH + SPACING[5];
    drawText(ctx, `已通关 ${done} / ${total}`, 24, infoY, {
      size: FONT.sm,
      color: theme.lineBold,
      baseline: 'middle',
    });
    if (best > 0) {
      drawText(ctx, `最快 ${formatTime(best)}`, screenW - 24, infoY, {
        size: FONT.sm,
        color: theme.lineBold,
        align: 'right',
        baseline: 'middle',
      });
    }

    // ---- 每日挑战卡 ----
    const dailyY = infoY + 32;
    const dailyH = 88;
    const dailyRect = { x: 24, y: dailyY, w: screenW - 48, h: dailyH };
    fillRoundRect(ctx, dailyRect.x, dailyRect.y, dailyRect.w, dailyRect.h, RADIUS.lg, theme.surface);
    drawText(ctx, '每日挑战', dailyRect.x + 20, dailyY + 28, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });
    const today = todayStr();
    drawText(ctx, today, dailyRect.x + dailyRect.w - 20, dailyY + 28, {
      size: FONT.sm,
      color: theme.lineBold,
      align: 'right',
      baseline: 'middle',
    });
    drawText(ctx, '每天一道，周一至周日难度递增', dailyRect.x + 20, dailyY + 58, {
      size: FONT.sm,
      color: theme.lineBold,
      baseline: 'middle',
    });
    this.hits.push({ kind: 'daily', rect: dailyRect });

    // ---- 继续游戏卡（有存档才显示）----
    const saved = loadBoard(d);
    let nextY = dailyY + dailyH + SPACING[4];
    if (saved) {
      const contH = 60;
      const contRect = { x: 24, y: nextY, w: screenW - 48, h: contH };
      fillRoundRect(ctx, contRect.x, contRect.y, contRect.w, contRect.h, RADIUS.md, theme.btn);
      drawText(ctx, '继续游戏', contRect.x + 20, nextY + contH / 2, {
        size: FONT.md,
        color: theme.textGiven,
        weight: 'bold',
        baseline: 'middle',
      });
      const meta = `${saved.levelId}  ${formatTime(saved.elapsedSeconds)}  ♥${saved.heartsLeft}`;
      drawText(ctx, meta, contRect.x + contRect.w - 20, nextY + contH / 2, {
        size: FONT.sm,
        color: theme.lineBold,
        align: 'right',
        baseline: 'middle',
      });
      this.hits.push({ kind: 'continue', difficulty: d, rect: contRect });
      nextY += contH + SPACING[3];
    }

    // ---- 开始新局（主按钮，贴底）----
    const btnH = 56;
    const btnY = screenH - layout.safeBottom - btnH - 24;
    const btnRect = { x: 24, y: btnY, w: screenW - 48, h: btnH };
    fillRoundRect(ctx, btnRect.x, btnRect.y, btnRect.w, btnRect.h, RADIUS.md, theme.textUser);
    drawText(ctx, saved ? '换一局新的' : '开始新局', screenW / 2, btnY + btnH / 2, {
      size: FONT.lg,
      color: '#FFFFFF',
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    this.hits.push({ kind: 'start', difficulty: d, rect: btnRect });
  }

  onTouchStart(x: number, y: number): boolean {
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
    switch (h.kind) {
      case 'tab':
        if (h.difficulty && h.difficulty !== this.activeTab) {
          this.activeTab = h.difficulty;
          this.ctx.markDirty();
        }
        break;
      case 'daily':
        this.payload?.onDaily();
        break;
      case 'continue':
        if (h.difficulty) this.payload?.onContinue(h.difficulty);
        break;
      case 'start':
        if (h.difficulty) this.payload?.onStartNew(h.difficulty);
        break;
    }
  }
}
