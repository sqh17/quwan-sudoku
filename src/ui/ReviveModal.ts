/**
 * 复活弹窗 —— 对齐规格书 §3.2 / §9.2
 *
 * 触发条件：MEDIUM / HARD 红心扣到 0。
 * ENTRY / EASY 永不弹（无红心机制）。
 *
 * 两个出口：
 *  - 看激励视频复活：hearts = 1，继续残局
 *  - 放弃：本局结束，返回大厅（清除该难度存档）
 *
 * ⚠️ 广告失败时**不得**直接发放复活（§9.6 绝对禁止），
 * 必须提示失败，让玩家选择放弃。
 */

import type { Theme } from '../ui/theme';
import type { Ctx } from '../ui/draw';
import { dim, drawText, fillRoundRect } from '../ui/draw';
import type { Layout } from '../utils/layout';
import { RADIUS, FONT } from '../utils/layout';

export type ReviveAction = 'revive' | 'giveup';

interface Button {
  action: ReviveAction;
  label: string;
  primary: boolean;
  rect: { x: number; y: number; w: number; h: number };
}

export class ReviveModal {
  private buttons: Button[] = [];
  private visible = false;
  /** 广告加载中，按钮置灰防连点 */
  private loading = false;
  /** 广告失败提示 */
  private errorMsg = '';

  show(): void {
    this.visible = true;
    this.loading = false;
    this.errorMsg = '';
  }

  hide(): void {
    this.visible = false;
    this.buttons = [];
  }

  setLoading(v: boolean): void {
    this.loading = v;
  }

  setError(msg: string): void {
    this.errorMsg = msg;
    this.loading = false;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  draw(ctx: Ctx, layout: Layout, theme: Theme): void {
    if (!this.visible) return;
    const { screenW, screenH } = layout;

    dim(ctx, screenW, screenH, 0.6);

    const cardW = Math.min(screenW - 64, 320);
    const cardH = 260;
    const cardX = (screenW - cardW) / 2;
    const cardY = (screenH - cardH) / 2;
    const cx = screenW / 2;

    fillRoundRect(ctx, cardX, cardY, cardW, cardH, RADIUS.lg, theme.surface);

    drawText(ctx, '红心用完了', cx, cardY + 46, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    drawText(ctx, '看一段视频，恢复 1 颗红心继续这局', cx, cardY + 80, {
      size: FONT.sm,
      color: theme.lineBold,
      align: 'center',
      baseline: 'middle',
    });

    if (this.errorMsg) {
      drawText(ctx, this.errorMsg, cx, cardY + 104, {
        size: FONT.xs,
        color: theme.err,
        align: 'center',
        baseline: 'middle',
      });
    }

    const btnH = 48;
    const padX = 20;
    const innerW = cardW - padX * 2;

    this.buttons = [
      {
        action: 'revive',
        label: this.loading ? '加载中…' : '看视频复活',
        primary: true,
        rect: { x: cardX + padX, y: cardY + 130, w: innerW, h: btnH },
      },
      {
        action: 'giveup',
        label: '放弃本局',
        primary: false,
        rect: { x: cardX + padX, y: cardY + 130 + btnH + 12, w: innerW, h: btnH },
      },
    ];

    for (const b of this.buttons) {
      const disabled = b.action === 'revive' && this.loading;
      ctx.globalAlpha = disabled ? 0.4 : 1;
      fillRoundRect(
        ctx,
        b.rect.x,
        b.rect.y,
        b.rect.w,
        b.rect.h,
        RADIUS.md,
        b.primary ? theme.textUser : theme.btn
      );
      drawText(ctx, b.label, b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2, {
        size: FONT.md,
        color: b.primary ? '#FFFFFF' : theme.textGiven,
        weight: b.primary ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
      });
      ctx.globalAlpha = 1;
    }
  }

  hitTest(x: number, y: number): ReviveAction | null {
    if (!this.visible) return null;
    for (const b of this.buttons) {
      if (b.action === 'revive' && this.loading) continue;
      const r = b.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return b.action;
    }
    return null;
  }
}
