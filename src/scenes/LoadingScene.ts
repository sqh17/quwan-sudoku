/**
 * 加载场景 —— 对齐规格书 §3.1
 *
 * 职责：加载题库、读存档、显示 Logo + 进度条 + 适龄提示。
 * 失败时显示重试按钮（§13 #3），不进入游戏。
 */

import { Scene, type SceneContext } from './Scene';
import type { LevelBank } from '../managers/LevelBank';
import { loadLevelBank } from '../managers/LevelBank';
import { clear, drawText, fillRoundRect } from '../ui/draw';
import { drawButton, onColor, withAlpha } from '../ui/components';
import { drawIcon } from '../ui/icons';
import { getTheme } from '../ui/theme';
import { RADIUS, FONT } from '../utils/layout';
import { log } from '../utils/platform';

export interface LoadingPayload {
  onReady: (bank: LevelBank) => void;
}

type LoadState = 'loading' | 'ready' | 'error';

export class LoadingScene extends Scene {
  private state: LoadState = 'loading';
  private progress = 0;
  private errorMsg = '';
  private retryRect = { x: 0, y: 0, w: 0, h: 0 };
  private onReady: ((bank: LevelBank) => void) | null = null;

  constructor(ctx: SceneContext) {
    super('LOADING', ctx);
  }

  onEnter(payload?: unknown): void {
    const p = payload as LoadingPayload | undefined;
    this.onReady = p?.onReady ?? null;
    this.state = 'loading';
    this.progress = 0;
    this.errorMsg = '';
    void this.load();
  }

  private async load(): Promise<void> {
    // 进度条假动画：真实加载很快，但瞬间跳满会显得卡顿
    this.progress = 0.15;
    this.ctx.markDirty();

    try {
      const bank = await loadLevelBank();
      this.progress = 1;
      this.state = 'ready';
      this.ctx.markDirty();
      log.info('题库就绪');
      this.onReady?.(bank);
    } catch (e) {
      this.state = 'error';
      this.errorMsg = '资源加载失败';
      this.ctx.markDirty();
      log.error('加载失败', e);
    }
  }

  draw(): void {
    const { ctx, layout } = this.ctx;
    const theme = getTheme('paper');
    const { screenW, screenH } = layout;

    clear(ctx, screenW, screenH, theme.bg);

    const cx = screenW / 2;
    const accent = theme.textUser;

    // 品牌标记
    const markSize = 76;
    const markY = screenH * 0.28;
    fillRoundRect(ctx, cx - markSize / 2, markY, markSize, markSize, 22, accent);
    drawIcon(ctx, 'grid', cx, markY + markSize / 2, 40, onColor(accent));

    drawText(ctx, '趣玩数独', cx, markY + markSize + 38, {
      size: 34,
      color: theme.textGiven,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, '每天一道，越玩越清醒', cx, markY + markSize + 70, {
      size: FONT.sm,
      color: withAlpha(theme.textGiven, 0.58),
      align: 'center',
      baseline: 'middle',
    });

    if (this.state === 'loading') {
      // 进度条
      const barW = Math.min(screenW - 96, 240);
      const barH = 8;
      const barX = (screenW - barW) / 2;
      const barY = screenH * 0.58;
      fillRoundRect(ctx, barX, barY, barW, barH, 4, withAlpha(theme.lineBold, 0.16));
      fillRoundRect(ctx, barX, barY, barW * this.progress, barH, 4, accent);
      drawText(ctx, '正在准备题库…', cx, barY + 24, {
        size: FONT.xs,
        color: theme.lineBold,
        align: 'center',
        baseline: 'middle',
      });
    } else if (this.state === 'error') {
      drawText(ctx, this.errorMsg, cx, screenH * 0.54, {
        size: FONT.md,
        color: theme.err,
        align: 'center',
        baseline: 'middle',
      });

      // 重试按钮
      const btnW = 148;
      const btnH = 48;
      this.retryRect = { x: (screenW - btnW) / 2, y: screenH * 0.62, w: btnW, h: btnH };
      drawButton(ctx, this.retryRect, '重新加载', theme, {
        variant: 'primary',
        icon: 'spark',
        radius: RADIUS.md,
      });
    }

    // 适龄提示（§1.1：8+）
    drawText(ctx, '适龄提示：8+', cx, screenH - layout.safeBottom - 32, {
      size: FONT.xs,
      color: withAlpha(theme.textGiven, 0.68),
      align: 'center',
      baseline: 'middle',
    });
    // 底部说明
    drawText(ctx, '本游戏不含内购，适合 8 岁以上玩家', cx, screenH - layout.safeBottom - 14, {
      size: FONT.xs,
      color: withAlpha(theme.lineBold, 0.84),
      align: 'center',
      baseline: 'middle',
    });
  }

  onTouchStart(x: number, y: number): boolean {
    if (this.state !== 'error') return false;
    const r = this.retryRect;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      this.state = 'loading';
      this.errorMsg = '';
      this.ctx.markDirty();
      void this.load();
      return true;
    }
    return false;
  }
}
