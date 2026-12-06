/**
 * Canvas 矢量图标。
 *
 * 小游戏不引入图片图集，图标全部由路径绘制，保证任意 DPR 清晰。
 */

import { roundRectPath, type Ctx } from './draw';

export type IconName =
  | 'back'
  | 'forward'
  | 'pause'
  | 'play'
  | 'undo'
  | 'erase'
  | 'notes'
  | 'hint'
  | 'heart'
  | 'check'
  | 'trophy'
  | 'spark'
  | 'grid'
  | 'close'
  | 'settings'
  | 'sound'
  | 'mute'
  | 'vibration'
  | 'lock';

export function drawIcon(
  ctx: Ctx,
  name: IconName,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  const s = size;
  const lw = Math.max(1.6, s * 0.09);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (name) {
    case 'back':
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.2, cy - s * 0.32);
      ctx.lineTo(cx - s * 0.16, cy);
      ctx.lineTo(cx + s * 0.2, cy + s * 0.32);
      ctx.stroke();
      break;
    case 'forward':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.16, cy - s * 0.3);
      ctx.lineTo(cx + s * 0.18, cy);
      ctx.lineTo(cx - s * 0.16, cy + s * 0.3);
      ctx.stroke();
      break;
    case 'pause':
      roundBar(ctx, cx - s * 0.22, cy - s * 0.3, s * 0.14, s * 0.6, s * 0.05);
      roundBar(ctx, cx + s * 0.08, cy - s * 0.3, s * 0.14, s * 0.6, s * 0.05);
      break;
    case 'play':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.2, cy - s * 0.3);
      ctx.lineTo(cx + s * 0.3, cy);
      ctx.lineTo(cx - s * 0.2, cy + s * 0.3);
      ctx.closePath();
      ctx.fill();
      break;
    case 'undo':
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.3, cy + s * 0.2);
      ctx.bezierCurveTo(cx + s * 0.08, cy - s * 0.3, cx - s * 0.34, cy - s * 0.2, cx - s * 0.34, cy + s * 0.06);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.36, cy + s * 0.06);
      ctx.lineTo(cx - s * 0.12, cy - s * 0.03);
      ctx.moveTo(cx - s * 0.36, cy + s * 0.06);
      ctx.lineTo(cx - s * 0.17, cy + s * 0.25);
      ctx.stroke();
      break;
    case 'erase':
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.55);
      ctx.beginPath();
      ctx.moveTo(-s * 0.34, -s * 0.12);
      ctx.lineTo(s * 0.2, -s * 0.32);
      ctx.lineTo(s * 0.34, s * 0.04);
      ctx.lineTo(-s * 0.2, s * 0.24);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.06, -s * 0.27);
      ctx.lineTo(s * 0.08, s * 0.09);
      ctx.stroke();
      ctx.restore();
      break;
    case 'notes':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.32, cy + s * 0.3);
      ctx.lineTo(cx + s * 0.26, cy - s * 0.28);
      ctx.lineTo(cx + s * 0.35, cy - s * 0.19);
      ctx.lineTo(cx - s * 0.23, cy + s * 0.39);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.32, cy + s * 0.3);
      ctx.lineTo(cx - s * 0.23, cy + s * 0.39);
      ctx.stroke();
      break;
    case 'hint':
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.08, s * 0.25, Math.PI * 0.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.12, cy + s * 0.2);
      ctx.lineTo(cx + s * 0.12, cy + s * 0.2);
      ctx.moveTo(cx - s * 0.09, cy + s * 0.32);
      ctx.lineTo(cx + s * 0.09, cy + s * 0.32);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.4, cy - s * 0.18);
      ctx.lineTo(cx - s * 0.3, cy - s * 0.12);
      ctx.moveTo(cx + s * 0.4, cy - s * 0.18);
      ctx.lineTo(cx + s * 0.3, cy - s * 0.12);
      ctx.moveTo(cx, cy - s * 0.44);
      ctx.lineTo(cx, cy - s * 0.34);
      ctx.stroke();
      break;
    case 'heart':
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.36);
      ctx.bezierCurveTo(cx - s * 0.58, cy + s * 0.02, cx - s * 0.42, cy - s * 0.38, cx, cy - s * 0.13);
      ctx.bezierCurveTo(cx + s * 0.42, cy - s * 0.38, cx + s * 0.58, cy + s * 0.02, cx, cy + s * 0.36);
      ctx.fill();
      break;
    case 'check':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.32, cy);
      ctx.lineTo(cx - s * 0.08, cy + s * 0.25);
      ctx.lineTo(cx + s * 0.36, cy - s * 0.28);
      ctx.stroke();
      break;
    case 'trophy':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.26, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.26, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.2, cy + s * 0.02);
      ctx.quadraticCurveTo(cx + s * 0.14, cy + s * 0.3, cx, cy + s * 0.3);
      ctx.quadraticCurveTo(cx - s * 0.14, cy + s * 0.3, cx - s * 0.2, cy + s * 0.02);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.36, cy - s * 0.23);
      ctx.quadraticCurveTo(cx - s * 0.5, cy + s * 0.02, cx - s * 0.2, cy + s * 0.04);
      ctx.moveTo(cx + s * 0.36, cy - s * 0.23);
      ctx.quadraticCurveTo(cx + s * 0.5, cy + s * 0.02, cx + s * 0.2, cy + s * 0.04);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.3);
      ctx.lineTo(cx, cy + s * 0.42);
      ctx.moveTo(cx - s * 0.18, cy + s * 0.42);
      ctx.lineTo(cx + s * 0.18, cy + s * 0.42);
      ctx.stroke();
      break;
    case 'spark':
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.42);
      ctx.quadraticCurveTo(cx + s * 0.07, cy - s * 0.08, cx + s * 0.4, cy);
      ctx.quadraticCurveTo(cx + s * 0.07, cy + s * 0.08, cx, cy + s * 0.42);
      ctx.quadraticCurveTo(cx - s * 0.07, cy + s * 0.08, cx - s * 0.4, cy);
      ctx.quadraticCurveTo(cx - s * 0.07, cy - s * 0.08, cx, cy - s * 0.42);
      ctx.fill();
      break;
    case 'grid': {
      const gap = s * 0.27;
      const dot = s * 0.1;
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          ctx.beginPath();
          ctx.arc(cx + c * gap, cy + r * gap, dot, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'close':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.28, cy - s * 0.28);
      ctx.lineTo(cx + s * 0.28, cy + s * 0.28);
      ctx.moveTo(cx + s * 0.28, cy - s * 0.28);
      ctx.lineTo(cx - s * 0.28, cy + s * 0.28);
      ctx.stroke();
      break;
    case 'settings':
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.08, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * s * 0.31, cy + Math.sin(a) * s * 0.31);
        ctx.lineTo(cx + Math.cos(a) * s * 0.43, cy + Math.sin(a) * s * 0.43);
        ctx.stroke();
      }
      break;
    case 'sound':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.38, cy - s * 0.12);
      ctx.lineTo(cx - s * 0.2, cy - s * 0.12);
      ctx.lineTo(cx + s * 0.02, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.02, cy + s * 0.32);
      ctx.lineTo(cx - s * 0.2, cy + s * 0.12);
      ctx.lineTo(cx - s * 0.38, cy + s * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + s * 0.05, cy, s * 0.22, -0.8, 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + s * 0.05, cy, s * 0.36, -0.7, 0.7);
      ctx.stroke();
      break;
    case 'mute':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.38, cy - s * 0.12);
      ctx.lineTo(cx - s * 0.2, cy - s * 0.12);
      ctx.lineTo(cx + s * 0.02, cy - s * 0.32);
      ctx.lineTo(cx + s * 0.02, cy + s * 0.32);
      ctx.lineTo(cx - s * 0.2, cy + s * 0.12);
      ctx.lineTo(cx - s * 0.38, cy + s * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.18, cy - s * 0.2);
      ctx.lineTo(cx + s * 0.4, cy + s * 0.2);
      ctx.moveTo(cx + s * 0.4, cy - s * 0.2);
      ctx.lineTo(cx + s * 0.18, cy + s * 0.2);
      ctx.stroke();
      break;
    case 'vibration':
      roundRectPath(ctx, cx - s * 0.2, cy - s * 0.38, s * 0.36, s * 0.76, s * 0.06);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.4, cy - s * 0.16);
      ctx.lineTo(cx - s * 0.48, cy - s * 0.08);
      ctx.moveTo(cx - s * 0.46, cy + s * 0.02);
      ctx.lineTo(cx - s * 0.36, cy + s * 0.1);
      ctx.moveTo(cx + s * 0.36, cy - s * 0.16);
      ctx.lineTo(cx + s * 0.46, cy - s * 0.08);
      ctx.moveTo(cx + s * 0.4, cy + s * 0.02);
      ctx.lineTo(cx + s * 0.5, cy + s * 0.1);
      ctx.stroke();
      break;
    case 'lock':
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.12, s * 0.22, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.22, cy - s * 0.12);
      ctx.lineTo(cx - s * 0.22, cy + s * 0.02);
      ctx.moveTo(cx + s * 0.22, cy - s * 0.12);
      ctx.lineTo(cx + s * 0.22, cy + s * 0.02);
      ctx.stroke();
      roundBar(ctx, cx - s * 0.3, cy + s * 0.02, s * 0.6, s * 0.38, s * 0.06);
      break;
  }

  ctx.restore();
}

function roundBar(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
  ctx.fill();
}
