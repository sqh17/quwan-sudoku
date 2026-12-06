/**
 * Canvas 高层视觉组件。
 *
 * 统一卡片、按钮、颜色对比和轻阴影，避免各场景重复拼视觉状态。
 */

import type { Ctx } from './draw';
import { drawText, fillRoundRect, measureText, strokeRoundRect } from './draw';
import type { Theme } from './theme';
import { drawIcon, type IconName } from './icons';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace('#', '');
  const normalized = raw.length === 3
    ? raw.split('').map((c) => c + c).join('')
    : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return hex;
  const value = Number.parseInt(normalized, 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * 自动选择可读前景色。
 * 用于修正暗色主题浅蓝按钮上白字对比度不足的问题。
 */
export function onColor(hex: string): string {
  const raw = hex.replace('#', '');
  const normalized = raw.length === 3
    ? raw.split('').map((c) => c + c).join('')
    : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return '#FFFFFF';
  const value = Number.parseInt(normalized, 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.42 ? '#171512' : '#FFFFFF';
}

export function drawCard(
  ctx: Ctx,
  rect: Rect,
  theme: Theme,
  opts: { radius?: number; fill?: string; shadow?: boolean; border?: boolean } = {}
): void {
  const radius = opts.radius ?? 14;
  const fill = opts.fill ?? theme.surface;
  const dark = theme.id === 'dark';

  ctx.save();
  if (opts.shadow !== false) {
    ctx.shadowColor = dark ? 'rgba(0,0,0,0.42)' : 'rgba(55,42,24,0.10)';
    ctx.shadowBlur = dark ? 16 : 12;
    ctx.shadowOffsetY = 5;
  }
  fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius, fill);
  ctx.restore();

  if (opts.border !== false) {
    strokeRoundRect(
      ctx,
      rect.x + 0.5,
      rect.y + 0.5,
      rect.w - 1,
      rect.h - 1,
      radius,
      withAlpha(theme.lineBold, dark ? 0.28 : 0.16),
      1
    );
  }
}

export function drawButton(
  ctx: Ctx,
  rect: Rect,
  label: string,
  theme: Theme,
  opts: {
    variant?: 'primary' | 'secondary';
    icon?: IconName;
    disabled?: boolean;
    radius?: number;
    shadow?: boolean;
  } = {}
): void {
  const variant = opts.variant ?? 'secondary';
  const disabled = opts.disabled ?? false;
  const primary = variant === 'primary';
  const bg = primary ? theme.textUser : theme.btn;
  const fg = primary ? onColor(theme.textUser) : theme.textGiven;
  const radius = opts.radius ?? 10;

  ctx.save();
  ctx.globalAlpha = disabled ? 0.4 : 1;

  if (primary && opts.shadow !== false) {
    ctx.shadowColor = withAlpha(theme.textUser, theme.id === 'dark' ? 0.28 : 0.22);
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
  }
  fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius, bg);
  ctx.restore();

  if (!primary) {
    strokeRoundRect(
      ctx,
      rect.x + 0.5,
      rect.y + 0.5,
      rect.w - 1,
      rect.h - 1,
      radius,
      withAlpha(theme.lineBold, theme.id === 'dark' ? 0.3 : 0.16),
      1
    );
  }

  ctx.save();
  ctx.globalAlpha = disabled ? 0.45 : 1;
  const labelW = measureText(ctx, label, 16, 'bold');
  const iconSize = 18;
  const gap = opts.icon ? 8 : 0;
  const totalW = labelW + (opts.icon ? iconSize + gap : 0);
  const startX = rect.x + (rect.w - totalW) / 2;
  const cy = rect.y + rect.h / 2;

  if (opts.icon) drawIcon(ctx, opts.icon, startX + iconSize / 2, cy, iconSize, fg);
  drawText(ctx, label, startX + (opts.icon ? iconSize + gap : 0), cy, {
    size: 16,
    color: fg,
    weight: 'bold',
    baseline: 'middle',
  });
  ctx.restore();
}
