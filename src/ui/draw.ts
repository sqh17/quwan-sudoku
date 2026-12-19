/**
 * Canvas 绘制工具
 *
 * 小游戏的 Canvas 2D 与浏览器基本一致，但没有 DOM，所有绘制都靠手写路径。
 * 这里收敛常用原语，避免各场景重复写 ctx.beginPath()。
 */

import { FONT_FAMILY } from '../ui/theme';

export type Ctx = CanvasRenderingContext2D;

/** 圆角矩形路径（不自动填充/描边） */
export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** 填充圆角矩形 */
export function fillRoundRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string
): void {
  ctx.fillStyle = color;
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fill();
}

/** 描边圆角矩形 */
export function strokeRoundRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
  lineWidth = 1
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  roundRectPath(ctx, x, y, w, h, r);
  ctx.stroke();
}

/** 实心矩形 */
export function fillRect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** 实心圆 */
export function fillCircle(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

export type TextAlign = 'left' | 'center' | 'right';
export type TextBaseline = 'top' | 'middle' | 'bottom' | 'alphabetic';

export interface TextOpts {
  size: number;
  color: string;
  weight?: 'normal' | 'bold';
  align?: TextAlign;
  baseline?: TextBaseline;
  /** 最大宽度，超出按此宽度压缩 */
  maxWidth?: number;
}

/** 绘制文字 */
export function drawText(ctx: Ctx, text: string, x: number, y: number, o: TextOpts): void {
  ctx.font = `${o.weight ?? 'normal'} ${o.size}px ${FONT_FAMILY}`;
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = o.baseline ?? 'alphabetic';
  if (o.maxWidth) ctx.fillText(text, x, y, o.maxWidth);
  else ctx.fillText(text, x, y);
}

/** 测量文字宽度 */
export function measureText(ctx: Ctx, text: string, size: number, weight: 'normal' | 'bold' = 'normal'): number {
  ctx.font = `${weight} ${size}px ${FONT_FAMILY}`;
  return ctx.measureText(text).width;
}

/**
 * 按宽度折行（中文按字断，英文/数字按词断）。
 *
 * 为什么不用 `drawText({maxWidth})`：canvas 的 `fillText(text,x,y,maxWidth)`
 * 是**横向压缩**文字，长文案会挤成一团难以辨认。提示条这类固定宽度的
 * 信息区必须真正折行。
 *
 * @param maxLines 超出时截断并加省略号
 */
export function wrapText(
  ctx: Ctx,
  text: string,
  size: number,
  maxWidth: number,
  maxLines = 2,
  weight: 'normal' | 'bold' = 'normal'
): string[] {
  ctx.font = `${weight} ${size}px ${FONT_FAMILY}`;
  const widthOf = (s: string): number => ctx.measureText(s).width;

  // 先把连续 ASCII 单词/数字绑成不可拆的块，中文逐字成块
  const tokens: string[] = [];
  let ascii = '';
  const flushAscii = (): void => {
    if (ascii) {
      tokens.push(ascii);
      ascii = '';
    }
  };
  for (const ch of text) {
    if (/[A-Za-z0-9:＋+\-]/.test(ch)) {
      ascii += ch;
    } else {
      flushAscii();
      tokens.push(ch);
    }
  }
  flushAscii();

  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    const next = line + token;
    if (line && widthOf(next) > maxWidth) {
      lines.push(line);
      line = widthOf(token) > maxWidth ? '' : token;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);

  if (lines.length <= maxLines) return lines;

  const kept = lines.slice(0, maxLines);
  let tail = kept[maxLines - 1];
  while (tail.length > 1 && widthOf(`${tail}…`) > maxWidth) tail = tail.slice(0, -1);
  kept[maxLines - 1] = `${tail}…`;
  return kept;
}

/** 清屏 */
export function clear(ctx: Ctx, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
}

/** 半透明遮罩 */
export function dim(ctx: Ctx, w: number, h: number, alpha = 0.5): void {
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.fillRect(0, 0, w, h);
}

/**
 * 画线（含 0.5px 偏移修正）。
 * Canvas 1px 线落在整数坐标上会跨两像素变虚，需要 +0.5。
 */
export function line(
  ctx: Ctx,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 1
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
