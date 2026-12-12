/**
 * 战绩海报与同题挑战分享。
 */

import { HAS_WX } from '../utils/platform';
import { formatTime, todayStr } from '../utils/time';
import { clear, drawText, fillCircle, fillRoundRect } from '../ui/draw';
import { drawIcon } from '../ui/icons';

export interface SharePayload {
  mode: 'MAIN' | 'DAILY' | 'CHALLENGE';
  levelId: string;
  bankVersion: string;
  difficultyLabel: string;
  elapsedSeconds: number;
  prevBestSeconds: number;
  isNewBest: boolean;
  streak?: number;
}

const POSTER_W = 750;
const POSTER_H = 1000;

export class ShareManager {
  async createPoster(info: SharePayload): Promise<string | null> {
    if (
      !HAS_WX ||
      typeof wx.createOffscreenCanvas !== 'function' ||
      typeof wx.canvasToTempFilePath !== 'function'
    ) {
      return null;
    }

    try {
      const canvas = wx.createOffscreenCanvas({
        type: '2d',
        width: POSTER_W,
        height: POSTER_H,
      });
      const ctx = canvas.getContext('2d');
      this.drawPoster(ctx, info);
      return await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 1500);
        wx.canvasToTempFilePath({
          canvas,
          fileType: 'png',
          quality: 1,
          success: (res) => {
            clearTimeout(timer);
            resolve(res.tempFilePath);
          },
          fail: () => {
            clearTimeout(timer);
            resolve(null);
          },
        });
      });
    } catch {
      return null;
    }
  }

  share(info: SharePayload, posterPath?: string): boolean {
    if (!HAS_WX || typeof wx.shareAppMessage !== 'function') return false;
    const query =
      `ch=${encodeURIComponent(info.levelId)}` +
      `&t=${Math.max(1, Math.floor(info.elapsedSeconds))}` +
      `&bv=${encodeURIComponent(info.bankVersion)}`;
    try {
      wx.shareAppMessage({
        title: `这局数独我用了 ${formatTime(info.elapsedSeconds)}，你敢来破纪录吗？`,
        imageUrl: posterPath,
        query,
      });
      return true;
    } catch {
      return false;
    }
  }

  private drawPoster(ctx: CanvasRenderingContext2D, info: SharePayload): void {
    const accent = '#B5651D';
    const ink = '#3A3226';
    const muted = '#8B7355';

    clear(ctx, POSTER_W, POSTER_H, '#F5EFE0');

    // 背景细网格，保持与游戏视觉一致但不干扰文字。
    for (let i = 0; i <= 10; i++) {
      const p = 60 + i * 63;
      ctx.strokeStyle = 'rgba(139,115,85,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, POSTER_H);
      ctx.moveTo(0, p);
      ctx.lineTo(POSTER_W, p);
      ctx.stroke();
    }

    ctx.save();
    ctx.shadowColor = 'rgba(55,42,24,0.18)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    fillRoundRect(ctx, 60, 80, 630, 840, 28, '#FFFBF0');
    ctx.restore();

    fillRoundRect(ctx, 60, 80, 630, 10, 5, accent);
    fillRoundRect(ctx, 100, 132, 58, 58, 16, accent);
    drawIcon(ctx, 'grid', 129, 161, 28, '#FFFFFF');
    drawText(ctx, '趣玩数独', 178, 150, {
      size: 34,
      color: ink,
      weight: 'bold',
      baseline: 'middle',
    });
    drawText(ctx, '本局用时', 375, 300, {
      size: 24,
      color: muted,
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, formatTime(info.elapsedSeconds), 375, 390, {
      size: 92,
      color: accent,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, info.difficultyLabel, 375, 470, {
      size: 28,
      color: ink,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    const bestText = info.isNewBest
      ? '刷新个人最佳纪录！'
      : info.prevBestSeconds > 0
        ? `个人最佳 ${formatTime(info.prevBestSeconds)}`
        : '首次完成';
    drawText(ctx, bestText, 375, 540, {
      size: info.isNewBest ? 28 : 24,
      color: info.isNewBest ? accent : muted,
      weight: info.isNewBest ? 'bold' : 'normal',
      align: 'center',
      baseline: 'middle',
      maxWidth: 500,
    });

    if (info.mode === 'DAILY' && info.streak !== undefined && info.streak > 0) {
      drawText(ctx, `累计攻克 ${info.streak} 天每日挑战`, 375, 590, {
        size: 22,
        color: muted,
        align: 'center',
        baseline: 'middle',
      });
    }

    fillCircle(ctx, 375, 690, 78, 'rgba(181,101,29,0.10)');
    drawText(ctx, formatTime(info.elapsedSeconds), 375, 690, {
      size: 44,
      color: accent,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, todayStr(), 375, 820, {
      size: 22,
      color: muted,
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, '同题挑战', 375, 858, {
      size: 18,
      color: muted,
      align: 'center',
      baseline: 'middle',
    });
  }
}
