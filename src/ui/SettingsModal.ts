/**
 * 设置弹窗：主题、音效、震动。
 */

import type { UserProfile } from '../managers/Storage';
import type { Theme, ThemeId } from './theme';
import { THEMES } from './theme';
import type { Ctx } from './draw';
import { dim, drawText, fillCircle, fillRoundRect, strokeRoundRect } from './draw';
import { drawButton, drawCard, withAlpha } from './components';
import { drawIcon } from './icons';
import type { Layout } from '../utils/layout';
import { FONT, RADIUS } from '../utils/layout';

export type SettingsAction =
  | { type: 'close' }
  | { type: 'theme'; theme: ThemeId }
  | { type: 'toggleSound' }
  | { type: 'toggleVibrate' };

interface Hit {
  action: SettingsAction;
  rect: { x: number; y: number; w: number; h: number };
}

const THEME_ORDER: ThemeId[] = ['paper', 'white', 'dark', 'wood'];

export class SettingsModal {
  private visible = false;
  private profile: UserProfile | null = null;
  private hits: Hit[] = [];

  show(profile: UserProfile): void {
    this.profile = profile;
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
    this.hits = [];
  }

  updateProfile(profile: UserProfile): void {
    this.profile = profile;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  draw(ctx: Ctx, layout: Layout, theme: Theme): void {
    const profile = this.profile;
    if (!this.visible || !profile) return;
    const { screenW, screenH } = layout;
    const accent = theme.textUser;

    dim(ctx, screenW, screenH, 0.62);
    const cardW = Math.min(screenW - 48, 342);
    const cardH = Math.min(438, screenH - layout.safeTop - layout.safeBottom - 32);
    const cardX = (screenW - cardW) / 2;
    const cardY = (screenH - cardH) / 2;
    const innerX = cardX + 20;
    const innerW = cardW - 40;
    this.hits = [];

    drawCard(ctx, { x: cardX, y: cardY, w: cardW, h: cardH }, theme, { radius: 16 });

    drawText(ctx, '设置', innerX, cardY + 30, {
      size: FONT.lg,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });
    const closeRect = { x: cardX + cardW - 52, y: cardY + 8, w: 44, h: 44 };
    drawIcon(ctx, 'close', closeRect.x + 22, closeRect.y + 22, 18, theme.lineBold);
    this.hits.push({ action: { type: 'close' }, rect: closeRect });

    drawText(ctx, '外观主题', innerX, cardY + 66, {
      size: FONT.xs,
      color: theme.lineBold,
      weight: 'bold',
      baseline: 'middle',
    });

    const themeGap = 10;
    const tileW = (innerW - themeGap) / 2;
    const tileH = 58;
    const tileStartY = cardY + 82;
    for (let i = 0; i < THEME_ORDER.length; i++) {
      const id = THEME_ORDER[i];
      const preview = THEMES[id];
      const col = i % 2;
      const row = Math.floor(i / 2);
      const rect = {
        x: innerX + col * (tileW + themeGap),
        y: tileStartY + row * (tileH + 8),
        w: tileW,
        h: tileH,
      };
      const active = profile.currentTheme === id;
      const unlocked = profile.unlockedThemes.includes(id);

      fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, 11, preview.surface);
      strokeRoundRect(
        ctx,
        rect.x + 0.5,
        rect.y + 0.5,
        rect.w - 1,
        rect.h - 1,
        11,
        active ? accent : withAlpha(theme.lineBold, 0.18),
        active ? 2 : 1
      );
      fillCircle(ctx, rect.x + rect.w - 19, rect.y + 18, 8, preview.textUser);
      drawText(ctx, preview.name, rect.x + 12, rect.y + 19, {
        size: FONT.sm,
        color: preview.textGiven,
        weight: active ? 'bold' : 'normal',
        baseline: 'middle',
      });
      drawText(ctx, unlocked ? (active ? '使用中' : '可使用') : '广告解锁', rect.x + 12, rect.y + 40, {
        size: 10,
        color: unlocked ? preview.lineBold : withAlpha(preview.lineBold, 0.74),
        baseline: 'middle',
      });
      if (!unlocked) {
        drawIcon(ctx, 'lock', rect.x + rect.w - 18, rect.y + rect.h - 16, 13, preview.lineBold);
      } else if (active) {
        drawIcon(ctx, 'check', rect.x + rect.w - 18, rect.y + rect.h - 16, 14, accent);
      }
      this.hits.push({ action: { type: 'theme', theme: id }, rect });
    }

    const soundY = cardY + 224;
    const vibrateY = cardY + 280;
    this.drawToggleRow(
      ctx,
      innerX,
      soundY,
      innerW,
      profile.soundOn ? 'sound' : 'mute',
      '音效',
      profile.soundOn,
      theme,
      { type: 'toggleSound' }
    );
    this.drawToggleRow(
      ctx,
      innerX,
      vibrateY,
      innerW,
      'vibration',
      '震动',
      profile.vibrateOn,
      theme,
      { type: 'toggleVibrate' }
    );

    const doneRect = {
      x: innerX,
      y: cardY + cardH - 68,
      w: innerW,
      h: 48,
    };
    drawButton(ctx, doneRect, '完成', theme, {
      variant: 'primary',
      radius: RADIUS.md,
    });
    this.hits.push({ action: { type: 'close' }, rect: doneRect });
  }

  hitTest(x: number, y: number): SettingsAction | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const hit = this.hits[i];
      const r = hit.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return hit.action;
    }
    return null;
  }

  private drawToggleRow(
    ctx: Ctx,
    x: number,
    y: number,
    w: number,
    icon: 'sound' | 'mute' | 'vibration',
    label: string,
    enabled: boolean,
    theme: Theme,
    action: SettingsAction
  ): void {
    const rowH = 46;
    strokeRoundRect(ctx, x + 0.5, y + 0.5, w - 1, rowH - 1, 10, withAlpha(theme.lineBold, 0.14), 1);
    drawIcon(ctx, icon, x + 23, y + rowH / 2, 18, enabled ? theme.textUser : theme.lineBold);
    drawText(ctx, label, x + 46, y + rowH / 2, {
      size: FONT.md,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });

    const track = { x: x + w - 58, y: y + 11, w: 44, h: 24 };
    fillRoundRect(
      ctx,
      track.x,
      track.y,
      track.w,
      track.h,
      12,
      enabled ? theme.textUser : withAlpha(theme.lineBold, 0.25)
    );
    fillCircle(
      ctx,
      enabled ? track.x + track.w - 12 : track.x + 12,
      track.y + track.h / 2,
      9,
      enabled ? theme.surface : theme.cell
    );
    this.hits.push({ action, rect: { x, y, w, h: rowH } });
  }
}
