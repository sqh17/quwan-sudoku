/**
 * 战绩海报与同题挑战分享。
 *
 * 合规要点（微信《小程序运营规范》3.1 诱导分享）：
 *   分享文案只陈述事实 + 说明点开是什么，**不做挑衅、不做奖励承诺**。
 *   旧文案「你敢来破纪录吗？」属于典型的竞争性诱导，真机上会被内容安全
 *   检测拦下并提示「分享内容含违规信息」。
 *
 * 尺寸要点：
 *   微信分享卡片的图片展示区是 **5:4**。原来按 750×1000（3:4）出图，
 *   会被居中裁掉上下两端，标题和日期都看不见。这里改成 750×600。
 */

import { HAS_WX } from '../utils/platform';
import { formatTime, todayStr } from '../utils/time';
import { clear, drawText, fillRoundRect } from '../ui/draw';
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

/** 5:4，匹配微信分享卡片的展示比例 */
const POSTER_W = 750;
const POSTER_H = 600;

/** 首页 / 菜单转发的兜底文案，同样保持中性 */
const DEFAULT_SHARE_TITLE = '趣玩数独 · 每天一局，练练脑子';

/**
 * 右上角「···」菜单转发用的内容。
 *
 * 菜单转发由 `wx.onShareAppMessage` 的注册回调提供，但回调是无参的，
 * 拿不到当前对局信息，所以这里存一份最新的，由场景主动更新。
 */
let menuShare: { title: string; imageUrl?: string; query?: string } | null = null;

export function setMenuShare(
  payload: { title: string; imageUrl?: string; query?: string } | null
): void {
  menuShare = payload;
}

/**
 * 开启右上角菜单的转发入口。
 *
 * 不调用 `wx.showShareMenu` 时，小游戏菜单里**根本没有「转发」这一项**——
 * 这是「分享没法用」的第一个原因。必须在启动时调用一次。
 */
export function setupShareMenu(): void {
  if (!HAS_WX) return;

  try {
    if (typeof wx.showShareMenu === 'function') {
      // 只开 shareAppMessage：小游戏的朋友圈分享支持度不一致，先不冒险
      wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage'] });
    }
  } catch {
    /* 老基础库没有该接口，忽略 */
  }

  try {
    if (typeof wx.onShareAppMessage === 'function') {
      wx.onShareAppMessage(() => {
        if (menuShare) return { ...menuShare };
        return { title: DEFAULT_SHARE_TITLE };
      });
    }
  } catch {
    /* 忽略 */
  }
}

/** 分享标题：只陈述战绩与「点开是什么」，长度控制在 30 字内避免被截断 */
export function buildShareTitle(info: SharePayload): string {
  return `这局数独我用了 ${formatTime(info.elapsedSeconds)}，点开是同一道题`;
}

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
    const title = buildShareTitle(info);

    // 菜单转发与按钮分享保持同一套文案，避免两处不一致
    setMenuShare({ title, imageUrl: posterPath, query });

    try {
      wx.shareAppMessage({ title, imageUrl: posterPath, query });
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
    for (let x = 0; x <= POSTER_W; x += 60) {
      ctx.strokeStyle = 'rgba(139,115,85,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, POSTER_H);
      ctx.stroke();
    }
    for (let y = 0; y <= POSTER_H; y += 60) {
      ctx.strokeStyle = 'rgba(139,115,85,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(POSTER_W, y);
      ctx.stroke();
    }

    // 主卡片
    ctx.save();
    ctx.shadowColor = 'rgba(55,42,24,0.18)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    fillRoundRect(ctx, 40, 36, 670, 528, 24, '#FFFBF0');
    ctx.restore();

    // 顶部色条
    fillRoundRect(ctx, 40, 36, 670, 8, 4, accent);

    // 品牌行
    fillRoundRect(ctx, 76, 76, 48, 48, 14, accent);
    drawIcon(ctx, 'grid', 100, 100, 24, '#FFFFFF');
    drawText(ctx, '趣玩数独', 136, 100, {
      size: 32,
      color: ink,
      weight: 'bold',
      baseline: 'middle',
    });

    // 用时（只出现一次，原来上下各有一处，重复且占空间）
    drawText(ctx, '本局用时', 375, 176, {
      size: 22,
      color: muted,
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, formatTime(info.elapsedSeconds), 375, 246, {
      size: 88,
      color: accent,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    // 难度
    drawText(ctx, info.difficultyLabel, 375, 318, {
      size: 28,
      color: ink,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
      maxWidth: 560,
    });

    // 个人最佳
    const bestText = info.isNewBest
      ? '刷新个人最佳纪录！'
      : info.prevBestSeconds > 0
        ? `个人最佳 ${formatTime(info.prevBestSeconds)}`
        : '首次完成';
    drawText(ctx, bestText, 375, 372, {
      size: info.isNewBest ? 28 : 24,
      color: info.isNewBest ? accent : muted,
      weight: info.isNewBest ? 'bold' : 'normal',
      align: 'center',
      baseline: 'middle',
      maxWidth: 560,
    });

    if (info.mode === 'DAILY' && info.streak !== undefined && info.streak > 0) {
      drawText(ctx, `连续 ${info.streak} 天每日挑战`, 375, 414, {
        size: 22,
        color: muted,
        align: 'center',
        baseline: 'middle',
      });
    }

    // 分隔线
    ctx.strokeStyle = 'rgba(139,115,85,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(100, 444);
    ctx.lineTo(650, 444);
    ctx.stroke();

    drawText(ctx, '同题挑战', 375, 482, {
      size: 22,
      color: accent,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, todayStr(), 375, 514, {
      size: 18,
      color: muted,
      align: 'center',
      baseline: 'middle',
    });
  }
}
