/**
 * 布局校验：顶部内容必须让开微信胶囊按钮。
 *
 * 背景：胶囊按钮（右上角「···」「○」）由微信绘制、永远在最上层，
 * canvas 盖不住它。之前 `safeTop` 只算了状态栏，导致大厅的「设置 /
 * 排行榜」和对局的「暂停」正好压在胶囊下面，点不到。
 *
 * 这里用几种典型机型尺寸跑 `computeLayout`，断言：
 *   1. safeTop 在胶囊下沿之下
 *   2. HUD 整条不与胶囊相交
 *   3. 大厅右上角两个按钮不与胶囊相交
 *   4. 对局暂停键不与胶囊相交
 */

import type { ScreenInfo } from '../src/utils/platform';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CapsuleRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

let failures = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

/** 两个矩形是否相交（边界接触视为不相交） */
function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function makeInfo(p: {
  width: number;
  height: number;
  statusBarHeight: number;
  safeTop: number;
  safeBottom: number;
  platform?: string;
}): ScreenInfo {
  return {
    width: p.width,
    height: p.height,
    pixelRatio: 3,
    safeArea: {
      top: p.safeTop,
      left: 0,
      right: p.width,
      bottom: p.height - p.safeBottom,
      width: p.width,
      height: p.height - p.safeTop - p.safeBottom,
    },
    statusBarHeight: p.statusBarHeight,
    safeAreaTop: p.safeTop,
    platform: p.platform ?? 'android',
  };
}

/** 微信胶囊的真实尺寸：高度固定 32，右侧距屏幕边约 7px */
function capsuleFor(width: number, statusBarHeight: number): CapsuleRect {
  const top = statusBarHeight + 4;
  const height = 32;
  const right = width - 7;
  const w = 87;
  return { top, bottom: top + height, left: right - w, right, width: w, height };
}

interface Case {
  name: string;
  info: ScreenInfo;
  capsule: CapsuleRect | null;
}

const cases: Case[] = [
  {
    name: 'Android 393×851（胶囊 32 高）',
    info: makeInfo({ width: 393, height: 851, statusBarHeight: 28, safeTop: 28, safeBottom: 0 }),
    capsule: capsuleFor(393, 28),
  },
  {
    name: 'Android 360×780 小屏',
    info: makeInfo({ width: 360, height: 780, statusBarHeight: 24, safeTop: 24, safeBottom: 0 }),
    capsule: capsuleFor(360, 24),
  },
  {
    name: 'iPhone 390×844（刘海屏）',
    info: makeInfo({
      width: 390,
      height: 844,
      statusBarHeight: 47,
      safeTop: 47,
      safeBottom: 34,
      platform: 'ios',
    }),
    capsule: capsuleFor(390, 47),
  },
  {
    name: '无胶囊信息（开发者工具 / 老基础库）',
    info: makeInfo({ width: 375, height: 667, statusBarHeight: 20, safeTop: 20, safeBottom: 0 }),
    capsule: null,
  },
];

async function main(): Promise<void> {
  /**
   * ⚠️ platform.ts 的 `HAS_WX` 在模块加载时就固定了
   * （`export const HAS_WX = typeof wx !== 'undefined'`），
   * 所以必须在 import layout 之前把 wx 挂到 globalThis，否则永远走降级分支。
   */
  const g = globalThis as unknown as { wx?: Record<string, unknown> };
  g.wx = {
    getMenuButtonBoundingClientRect: () => {
      throw new Error('case not injected');
    },
  };

  const {
    computeLayout,
    HUD_HEIGHT,
    CAPSULE_GAP,
    HINT_BAR_RESERVE,
    ANDROID_BOTTOM_INSET,
  } = await import('../src/utils/layout');

  for (const c of cases) {
    console.log(`\n[${c.name}]`);

    g.wx!.getMenuButtonBoundingClientRect = c.capsule
      ? () => c.capsule
      : () => {
          throw new Error('not supported');
        };

    const layout = computeLayout(c.info, { n: 9 });

    if (c.capsule) {
      check(
        'safeTop 在胶囊下沿之下',
        layout.safeTop >= c.capsule.bottom + CAPSULE_GAP,
        `safeTop=${layout.safeTop} capsule.bottom=${c.capsule.bottom}`
      );
      check(
        'capsuleBottom 已记录',
        layout.capsuleBottom === c.capsule.bottom,
        `实际 ${layout.capsuleBottom}`
      );

      const capsuleRect: Rect = {
        x: c.capsule.left,
        y: c.capsule.top,
        w: c.capsule.width,
        h: c.capsule.height,
      };

      // HUD 整条
      const hud: Rect = { x: 0, y: layout.safeTop, w: c.info.width, h: HUD_HEIGHT };
      check('HUD 不与胶囊相交', !intersects(hud, capsuleRect), `hud.y=${hud.y}`);

      // 大厅右上角：设置 / 排行榜（HomeScene: y = safeTop + 16 + 2, h = 44）
      const settings: Rect = { x: c.info.width - 56, y: layout.safeTop + 18, w: 44, h: 44 };
      const rank: Rect = { x: c.info.width - 100, y: layout.safeTop + 18, w: 44, h: 44 };
      check('大厅「设置」不与胶囊相交', !intersects(settings, capsuleRect), `settings.y=${settings.y}`);
      check('大厅「排行榜」不与胶囊相交', !intersects(rank, capsuleRect), `rank.y=${rank.y}`);

      // 对局暂停键（BoardRenderer.drawHud: x = screenW - 52, y = safeTop + 6, h = 44）
      const pause: Rect = { x: c.info.width - 52, y: layout.safeTop + 6, w: 44, h: 44 };
      check('对局「暂停」不与胶囊相交', !intersects(pause, capsuleRect), `pause.y=${pause.y}`);
    } else {
      // 无胶囊时必须保持原行为，否则会把老设备/工具的内容白白下推
      check('无胶囊时 safeTop 只取状态栏', layout.safeTop === 20, `实际 ${layout.safeTop}`);
      check('无胶囊时 capsuleBottom 为 0', layout.capsuleBottom === 0);
    }

    check(
      '棋盘仍在屏幕内',
      layout.board.y >= layout.safeTop && layout.board.y + layout.board.size <= c.info.height
    );
    check(
      '棋盘不压到提示文案条',
      layout.board.y + layout.board.size <= layout.toolbar.y - HINT_BAR_RESERVE + 0.5,
      `棋盘底 ${(layout.board.y + layout.board.size).toFixed(1)} vs 上限 ${(layout.toolbar.y - HINT_BAR_RESERVE).toFixed(1)}`
    );
    // 没接 Banner 时不该再预留 100px。宽屏上棋盘本就被「屏宽 - 48」卡住，
    // 尺寸不会变；只有被高度卡住时（如刘海屏）才会大一圈。两种情况都不能变小。
    const withoutBanner = computeLayout(c.info, { n: 9, withBanner: false });
    check(
      '关闭空广告位后棋盘不变小',
      withoutBanner.board.size >= layout.board.size,
      `有 Banner ${layout.board.size} → 无 Banner ${withoutBanner.board.size}`
    );
    check(
      '关闭空广告位后键盘下移',
      withoutBanner.keypad.y >= layout.keypad.y,
      `${layout.keypad.y.toFixed(1)} → ${withoutBanner.keypad.y.toFixed(1)}`
    );
    check('键盘在屏幕内', layout.keypad.y + layout.keypad.h <= c.info.height);
    if (c.info.platform === 'android') {
      // 安卓真机截图反馈：键盘贴到屏幕底边，被系统导航条压住
      check(
        '安卓键盘避开底部导航条',
        layout.keypad.y + layout.keypad.h <= c.info.height - ANDROID_BOTTOM_INSET + 0.5,
        `键盘底 ${(layout.keypad.y + layout.keypad.h).toFixed(1)} vs 上限 ${c.info.height - ANDROID_BOTTOM_INSET}`
      );
    } else {
      // 这里用无 Banner 的布局比：有 Banner 时键盘会被广告位再顶上去 100px
      const noBanner = computeLayout(c.info, { n: 9, withBanner: false });
      check(
        'iOS 只按系统安全区留白',
        Math.abs(noBanner.keypad.y + noBanner.keypad.h - c.info.safeArea.bottom) < 0.5,
        `键盘底 ${(noBanner.keypad.y + noBanner.keypad.h).toFixed(1)} vs safeArea.bottom ${c.info.safeArea.bottom}`
      );
    }

    // 数字键必须是正方形（用户明确要求），且一行不超出屏幕 —— 4/6/9 阶都要成立
    for (const n of [4, 6, 9]) {
      const l = computeLayout(c.info, { n });
      const sizes = l.keyRects.map((k) => `${k.w.toFixed(1)}×${k.h.toFixed(1)}`);
      check(
        `${n} 阶数字键为正方形`,
        l.keyRects.every((k) => Math.abs(k.w - k.h) < 0.01 && k.w > 0),
        sizes[0] ?? '无按键'
      );
      check(`${n} 阶按键数量与阶数一致`, l.keyRects.length === n, `实际 ${l.keyRects.length}`);
      if (l.keyRects.length > 0) {
        const first = l.keyRects[0];
        const last = l.keyRects[l.keyRects.length - 1];
        check(
          `${n} 阶键盘一行不超出屏幕`,
          first.x >= 0 && last.x + last.w <= c.info.width + 0.5,
          `x ${first.x.toFixed(1)}..${(last.x + last.w).toFixed(1)} / 宽 ${c.info.width}`
        );
      }
      check(
        `${n} 阶键盘不压到工具栏`,
        l.toolbar.y + l.toolbar.h <= l.keypad.y + 0.5,
        `toolbar 底 ${(l.toolbar.y + l.toolbar.h).toFixed(1)} vs keypad 顶 ${l.keypad.y.toFixed(1)}`
      );
      check(
        `${n} 阶键盘不超出屏幕底部`,
        l.keypad.y + l.keypad.h <= c.info.height + 0.5,
        `底 ${(l.keypad.y + l.keypad.h).toFixed(1)} / 高 ${c.info.height}`
      );
    }
  }

  console.log('');
  if (failures > 0) {
    console.error(`❌ 布局校验失败：${failures} 项\n`);
    process.exit(1);
  }
  console.log('✅ 布局校验通过\n');
}

void main();
