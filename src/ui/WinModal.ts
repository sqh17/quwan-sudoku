/**
 * 通关结算弹窗 —— 对齐规格书 §5.7 / §10.2
 *
 * 展示内容随模式变化：
 *  - 主线：用时（大字）、个人最佳对比、难度、下一局/返回
 *  - 每日：用时 + 连续天数 + 「明日再来」
 *  - 同题挑战：对手用时对比（"你 01:05，快于对手 13 秒！"）
 *
 * 文案白名单（§10.1 的约束同样适用于弹窗）：
 * 允许「本局用时」「刷新个人最佳纪录」「个人最佳」「累计攻克 X 天」
 * 禁止「击败 XX% 玩家」「全服排名」「分享得 XX」
 */

import type { Theme } from '../ui/theme';
import type { Ctx } from '../ui/draw';
import { dim, drawText, fillCircle, measureText } from '../ui/draw';
import { drawButton, drawCard, withAlpha } from '../ui/components';
import { drawIcon } from '../ui/icons';
import type { Layout } from '../utils/layout';
import { RADIUS, FONT } from '../utils/layout';
import { formatTime } from '../utils/time';

export interface WinInfo {
  mode: 'MAIN' | 'DAILY' | 'CHALLENGE';
  difficultyLabel: string;
  elapsedSeconds: number;
  /** 上一次的个人最佳（0 表示首次通关） */
  prevBestSeconds: number;
  /** 本次是否刷新纪录 */
  isNewBest: boolean;
  /** 每日模式：连续天数 */
  streak?: number;
  /** 挑战模式：对手用时 */
  opponentSeconds?: number;
  /** 是否首次通关该题（false 表示重玩） */
  isFirstClear: boolean;
  /**
   * 回看已完成的成绩（每日挑战）。
   *
   * 此时不是刚打完，标题改「已完成」，副文案也不能说「首次通关 / 个人最佳」，
   * 否则玩家会以为自己又通了一次关。
   */
  review?: boolean;
}

export type WinAction = 'next' | 'home' | 'retry' | 'share';

interface Button {
  action: WinAction;
  label: string;
  primary: boolean;
  rect: { x: number; y: number; w: number; h: number };
}

export class WinModal {
  private buttons: Button[] = [];
  private info: WinInfo | null = null;

  show(info: WinInfo): void {
    this.info = info;
  }

  hide(): void {
    this.info = null;
    this.buttons = [];
  }

  get visible(): boolean {
    return this.info !== null;
  }

  draw(ctx: Ctx, layout: Layout, theme: Theme): void {
    if (!this.info) return;
    const { screenW, screenH } = layout;

    dim(ctx, screenW, screenH, 0.58);

    const cardW = Math.min(screenW - 64, 340);
    const cardH = this.info.mode === 'CHALLENGE' ? 356 : 338;
    const cardX = (screenW - cardW) / 2;
    const cardY = (screenH - cardH) / 2;
    const cx = screenW / 2;

    drawCard(ctx, { x: cardX, y: cardY, w: cardW, h: cardH }, theme, { radius: RADIUS.lg });

    const iconName = this.info.mode === 'CHALLENGE'
      ? 'spark'
      : this.info.mode === 'DAILY'
        ? 'check'
        : 'trophy';
    fillCircle(ctx, cx, cardY + 42, 25, withAlpha(theme.textUser, 0.14));
    drawIcon(ctx, iconName, cx, cardY + 42, 23, theme.textUser);

    // 标题
    drawText(ctx, this.info.review ? '已完成' : '通关', cx, cardY + 82, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    drawText(ctx, this.info.difficultyLabel, cx, cardY + 106, {
      size: FONT.sm,
      color: theme.lineBold,
      align: 'center',
      baseline: 'middle',
    });

    // 用时（大字，font-xl）
    // 回看时若旧档没记过用时（dailyTimes 是后加的字段），显示占位符，
    // 否则会出现「00:00」让人以为自己 0 秒通关。
    const timeText =
      this.info.review && this.info.elapsedSeconds <= 0
        ? '—'
        : formatTime(this.info.elapsedSeconds);
    drawText(ctx, timeText, cx, cardY + 150, {
      size: FONT.xl + 8,
      color: theme.textUser,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    // 副文案
    let subY = cardY + 190;
    const sub = this.subtitle();
    for (const line of sub) {
      drawText(ctx, line, cx, subY, {
        size: FONT.sm,
        color: line.includes('刷新') ? theme.textUser : theme.lineBold,
        weight: line.includes('刷新') ? 'bold' : 'normal',
        align: 'center',
        baseline: 'middle',
      });
      subY += 22;
    }

    // 按钮
    this.buttons = [];
    const btnH = 48;
    const btnGap = 12;
    const padX = 20;
    const innerW = cardW - padX * 2;

    if (this.info.mode === 'DAILY') {
      // 每日：分享 + 返回大厅
      const y = cardY + cardH - padX - btnH;
      this.buttons.push(
        {
          action: 'share',
          label: '分享战绩',
          primary: false,
          rect: { x: cardX + padX, y, w: (innerW - btnGap) / 2, h: btnH },
        },
        {
          action: 'home',
          label: '返回大厅',
          primary: true,
          rect: { x: cardX + padX + (innerW - btnGap) / 2 + btnGap, y, w: (innerW - btnGap) / 2, h: btnH },
        }
      );
    } else {
      // 主线/挑战：下一局 + 分享 + 返回大厅
      const y = cardY + cardH - padX - btnH;
      const buttonW = (innerW - btnGap * 2) / 3;
      this.buttons.push(
        {
          action: this.info.mode === 'CHALLENGE' ? 'retry' : 'next',
          label: this.info.mode === 'CHALLENGE' ? '再来一局' : '下一局',
          primary: true,
          rect: { x: cardX + padX, y, w: buttonW, h: btnH },
        },
        {
          action: 'share',
          label: '分享',
          primary: false,
          rect: { x: cardX + padX + buttonW + btnGap, y, w: buttonW, h: btnH },
        },
        {
          action: 'home',
          label: '大厅',
          primary: false,
          rect: { x: cardX + padX + (buttonW + btnGap) * 2, y, w: buttonW, h: btnH },
        }
      );
    }

    for (const b of this.buttons) {
      drawButton(ctx, b.rect, b.label, theme, {
        variant: b.primary ? 'primary' : 'secondary',
        radius: RADIUS.md,
      });
    }
  }

  /** 副文案：按模式生成，全部落在白名单内 */
  private subtitle(): string[] {
    if (!this.info) return [];
    const out: string[] = [];
    const { mode, prevBestSeconds, isNewBest, streak, opponentSeconds, elapsedSeconds } = this.info;

    // 回看模式：只说明这是当天已完成的成绩，不出现「刷新 / 首次」等结算措辞
    if (this.info.review) {
      out.push('今天的每日挑战已完成');
      if (mode === 'DAILY' && streak !== undefined && streak > 0) {
        out.push(`累计攻克 ${streak} 天每日挑战`);
      }
      return out;
    }

    if (mode === 'CHALLENGE' && opponentSeconds !== undefined) {
      const diff = opponentSeconds - elapsedSeconds;
      if (diff > 0) out.push(`你 ${formatTime(elapsedSeconds)}，快于对手 ${diff} 秒！`);
      else if (diff < 0) out.push(`慢于对手 ${-diff} 秒，再来一局？`);
      else out.push(`与对手打平，${formatTime(elapsedSeconds)}`);
      return out;
    }

    if (isNewBest) {
      if (prevBestSeconds > 0) out.push(`刷新个人最佳纪录！（原 ${formatTime(prevBestSeconds)}）`);
      else out.push('首次通关，已记录为个人最佳');
    } else if (prevBestSeconds > 0) {
      out.push(`个人最佳 ${formatTime(prevBestSeconds)}`);
    }

    if (mode === 'DAILY' && streak !== undefined && streak > 0) {
      out.push(`累计攻克 ${streak} 天每日挑战`);
    }
    return out;
  }

  /** 命中测试；返回 null 表示点在弹窗内但非按钮（消费掉，防穿透） */
  hitTest(x: number, y: number): { action: WinAction | null } | null {
    if (!this.info) return null;
    for (const b of this.buttons) {
      const r = b.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return { action: b.action };
      }
    }
    return { action: null };
  }
}

/** 供外部测量用（调试） */
export function measureWinCard(ctx: Ctx, text: string): number {
  return measureText(ctx, text, FONT.sm);
}
