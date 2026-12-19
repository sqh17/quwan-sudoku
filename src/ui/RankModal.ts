/**
 * 好友排行榜弹窗。
 *
 * 主域只负责外框、Tab 和命中区；实际榜单由开放数据域绘制到 sharedCanvas。
 */

import type { Theme } from './theme';
import type { Ctx } from './draw';
import { dim, drawText, fillRoundRect, strokeRoundRect } from './draw';
import { drawCard, onColor, withAlpha } from './components';
import { drawIcon } from './icons';
import type { Layout } from '../utils/layout';
import { FONT } from '../utils/layout';
import { todayStr } from '../utils/time';

export type RankTab = 'total' | 'daily';

export type RankAction =
  | { type: 'close' }
  | { type: 'tab'; tab: RankTab };

interface Hit {
  action: RankAction;
  rect: { x: number; y: number; w: number; h: number };
}

export class RankModal {
  private visible = false;
  private tab: RankTab = 'total';
  private hits: Hit[] = [];
  private lastRequestKey = '';
  private refreshUntil = 0;

  show(): void {
    this.visible = true;
    this.lastRequestKey = '';
    this.refreshUntil = Date.now() + 2400;
  }

  hide(): void {
    this.visible = false;
    this.hits = [];
  }

  setTab(tab: RankTab): void {
    if (this.tab === tab) return;
    this.tab = tab;
    this.lastRequestKey = '';
    this.refreshUntil = Date.now() + 2400;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  get needsRefresh(): boolean {
    return this.visible && Date.now() < this.refreshUntil;
  }

  draw(ctx: Ctx, layout: Layout, theme: Theme): void {
    if (!this.visible) return;
    const { screenW, screenH } = layout;
    const accent = theme.textUser;

    dim(ctx, screenW, screenH, 0.62);
    const cardW = Math.min(screenW - 48, 342);
    const cardH = Math.min(470, screenH - layout.safeTop - layout.safeBottom - 32);
    const cardX = (screenW - cardW) / 2;
    const cardY = (screenH - cardH) / 2;
    const innerX = cardX + 20;
    const innerW = cardW - 40;
    this.hits = [];

    drawCard(ctx, { x: cardX, y: cardY, w: cardW, h: cardH }, theme, { radius: 16 });
    drawText(ctx, '好友排行榜', innerX, cardY + 30, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });
    const closeRect = { x: cardX + cardW - 52, y: cardY + 8, w: 44, h: 44 };
    drawIcon(ctx, 'close', closeRect.x + 22, closeRect.y + 22, 18, theme.lineBold);
    this.hits.push({ action: { type: 'close' }, rect: closeRect });

    const tabY = cardY + 58;
    const tabH = 38;
    fillRoundRect(ctx, innerX, tabY, innerW, tabH, 10, withAlpha(theme.lineBold, 0.1));
    const tabs: Array<{ id: RankTab; label: string }> = [
      { id: 'total', label: '累计通关' },
      { id: 'daily', label: '今日用时' },
    ];
    const tabW = (innerW - 8) / 2;
    for (let i = 0; i < tabs.length; i++) {
      const item = tabs[i];
      const rect = { x: innerX + 4 + i * tabW, y: tabY + 4, w: tabW - 4, h: tabH - 8 };
      const active = item.id === this.tab;
      if (active) {
        fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, 7, accent);
      }
      drawText(ctx, item.label, rect.x + rect.w / 2, rect.y + rect.h / 2, {
        size: FONT.xs,
        color: active ? onColor(accent) : theme.lineBold,
        weight: active ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
      });
      this.hits.push({ action: { type: 'tab', tab: item.id }, rect: { ...rect, h: tabH } });
    }

    const content = {
      x: innerX,
      y: cardY + 108,
      w: innerW,
      h: cardH - 128,
    };
    fillRoundRect(ctx, content.x, content.y, content.w, content.h, 12, theme.cell);
    strokeRoundRect(
      ctx,
      content.x + 0.5,
      content.y + 0.5,
      content.w - 1,
      content.h - 1,
      12,
      withAlpha(theme.lineBold, 0.16),
      1
    );

    this.drawSharedRank(ctx, content, layout, theme);
  }

  hitTest(x: number, y: number): RankAction | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const hit = this.hits[i];
      const r = hit.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return hit.action;
    }
    return null;
  }

  private drawSharedRank(
    ctx: Ctx,
    content: { x: number; y: number; w: number; h: number },
    layout: Layout,
    theme: Theme
  ): void {
    drawText(ctx, '加载中…', content.x + content.w / 2, content.y + 36, {
      size: FONT.xs,
      color: theme.lineBold,
      align: 'center',
      baseline: 'middle',
    });

    let odc: WechatMiniprogram.OpenDataContextLike | null = null;
    let shared: Canvas | undefined;
    try {
      odc = wx.getOpenDataContext();
      shared = odc.canvas as unknown as Canvas | undefined;
    } catch {
      /* 降级 */
    }

    if (!odc || !shared) {
      drawText(ctx, '排行榜暂不可用', content.x + content.w / 2, content.y + content.h / 2, {
        size: FONT.sm,
        color: theme.lineBold,
        align: 'center',
        baseline: 'middle',
      });
      return;
    }

    const width = Math.max(1, Math.round(content.w * layout.dpr));
    const height = Math.max(1, Math.round(content.h * layout.dpr));
    if (shared.width !== width) shared.width = width;
    if (shared.height !== height) shared.height = height;

    const palette = {
      bg: theme.bg,
      surface: theme.surface,
      cell: theme.cell,
      textGiven: theme.textGiven,
      lineBold: theme.lineBold,
      textUser: theme.textUser,
    };
    const date = todayStr();
    const requestKey = `${width}:${height}:${this.tab}:${date}:${theme.id}`;
    if (requestKey !== this.lastRequestKey) {
      this.lastRequestKey = requestKey;
      try {
        odc.postMessage({
          type: 'render',
          width,
          height,
          // sharedCanvas 是物理像素画布；开放数据域要按 dpr 缩放坐标系，
          // 否则 13px 的字被 drawImage 缩回逻辑尺寸后只剩 4px
          dpr: layout.dpr,
          tab: this.tab,
          todayDate: date,
          theme: palette,
        });
      } catch {
        /* 等待下一轮重绘降级 */
      }
    }

    try {
      ctx.drawImage(shared, content.x, content.y, content.w, content.h);
    } catch {
      drawText(ctx, '排行榜暂不可用', content.x + content.w / 2, content.y + content.h / 2, {
        size: FONT.sm,
        color: theme.lineBold,
        align: 'center',
        baseline: 'middle',
      });
    }
  }
}
