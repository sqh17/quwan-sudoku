/**
 * 布局计算 —— 对齐规格书 §2.6
 *
 * 所有尺寸单位均为逻辑像素（px），与 Canvas 绘制坐标一致。
 * 高 DPR 适配通过 canvas.width = width * dpr + ctx.scale(dpr) 完成。
 */

import type { ScreenInfo } from './platform';

/** 设计 Token（§2.1 - §2.3） */
export const SPACING = [4, 8, 12, 16, 24, 32, 48] as const;
export const RADIUS = { sm: 6, md: 10, lg: 14, full: 999 } as const;
export const FONT = { xs: 12, sm: 14, md: 16, lg: 20, xl: 28 } as const;
export const TOUCH_MIN = 44;

/** 固定高度（§2.6） */
export const HUD_HEIGHT = 56;
export const TOOLBAR_HEIGHT = 64;
export const KEYPAD_HEIGHT = 96;
export const BANNER_HEIGHT = 60;
export const BANNER_GAP = 40;
export const BOARD_MARGIN_X = 24;
export const VERTICAL_PADDING = 32;

export interface Layout {
  /** 屏幕逻辑尺寸 */
  screenW: number;
  screenH: number;
  dpr: number;

  /** 安全区顶部偏移（含状态栏） */
  safeTop: number;
  /** 安全区底部偏移（底部指示条） */
  safeBottom: number;

  /** 顶部 HUD */
  hud: { x: number; y: number; w: number; h: number };

  /** 棋盘 */
  board: { x: number; y: number; size: number; cellSize: number };

  /** 工具栏 */
  toolbar: { x: number; y: number; w: number; h: number };

  /** 输入键盘 */
  keypad: { x: number; y: number; w: number; h: number; keyW: number; keyH: number };

  /** 键盘按键的精确矩形（按 size 动态计算，4/6/9 阶等宽居中） */
  keyRects: Array<{ x: number; y: number; w: number; h: number }>;

  /** 该布局对应的盘面阶数（4 / 6 / 9） */
  boardSize: 4 | 6 | 9;

  /** Banner 预留区 */
  banner: { x: number; y: number; w: number; h: number };

  /** 是否空间紧张（小屏） */
  tight: boolean;
}

/**
 * 计算整体布局。
 *
 * 棋盘边长 = min(screenW - 48, availableHeight × 0.58)，取整到偶数（§2.6）。
 * availableHeight = safeHeight - 56 - 64 - 96 - 60 - 40 - 32
 *
 * @param opts.n 盘面阶数（4 / 6 / 9）。决定键盘按键个数与棋盘格子数。
 *               ⚠️ 4/6 阶时棋盘同样占满该边长，只是格子更大 —— 不要缩小棋盘。
 */
export function computeLayout(
  info: ScreenInfo,
  opts: { withBanner?: boolean; n?: 4 | 6 | 9 } = {}
): Layout {
  const withBanner = opts.withBanner ?? true;
  const n = opts.n ?? 9;
  const { width: screenW, height: screenH, pixelRatio: dpr } = info;

  const safeTop = Math.max(info.safeArea.top, info.statusBarHeight);
  const safeBottom = Math.max(0, screenH - info.safeArea.bottom);
  const safeHeight = screenH - safeTop - safeBottom;

  // 可用高度
  let available = safeHeight - HUD_HEIGHT - TOOLBAR_HEIGHT - KEYPAD_HEIGHT - VERTICAL_PADDING;
  if (withBanner) available -= BANNER_HEIGHT + BANNER_GAP;

  // 棋盘边长
  let size = Math.min(screenW - BOARD_MARGIN_X * 2, available * 0.58);
  size = Math.floor(size / 2) * 2; // 取整到偶数，保证格子等分
  size = Math.max(size, 200); // 下限保护

  // 垂直居中：棋盘在 HUD 与工具栏之间
  const boardAreaTop = safeTop + HUD_HEIGHT;
  const boardAreaBottom = screenH - safeBottom - (withBanner ? BANNER_HEIGHT + BANNER_GAP : 0) - KEYPAD_HEIGHT - TOOLBAR_HEIGHT;
  const boardAreaH = boardAreaBottom - boardAreaTop;
  const boardY = boardAreaTop + Math.max(0, (boardAreaH - size) / 2);

  const boardX = Math.round((screenW - size) / 2);

  // 工具栏紧贴键盘上方
  const keypadY = screenH - safeBottom - (withBanner ? BANNER_HEIGHT + BANNER_GAP : 0) - KEYPAD_HEIGHT;
  const toolbarY = keypadY - TOOLBAR_HEIGHT;

  // 键盘：n 个键一行，等宽居中
  const keypadW = screenW - BOARD_MARGIN_X * 2;
  const keyGap = 4;
  const keyH = KEYPAD_HEIGHT - 16;
  const keyW = (keypadW - keyGap * (n - 1)) / n;
  const keypadY2 = keypadY; // 保持上面的计算
  const keyStartX = (screenW - (keyW * n + keyGap * (n - 1))) / 2;
  const keyRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (let i = 0; i < n; i++) {
    keyRects.push({ x: keyStartX + i * (keyW + keyGap), y: keypadY2 + 8, w: keyW, h: keyH });
  }

  return {
    screenW,
    screenH,
    dpr,
    safeTop,
    safeBottom,
    hud: { x: 0, y: safeTop, w: screenW, h: HUD_HEIGHT },
    board: {
      x: boardX,
      y: Math.round(boardY),
      size,
      cellSize: size / n,
    },
    toolbar: { x: 0, y: toolbarY, w: screenW, h: TOOLBAR_HEIGHT },
    keypad: {
      x: BOARD_MARGIN_X,
      y: keypadY,
      w: keypadW,
      h: KEYPAD_HEIGHT,
      keyW,
      keyH,
    },
    keyRects,
    boardSize: n,
    banner: {
      x: 0,
      y: screenH - safeBottom - BANNER_HEIGHT,
      w: screenW,
      h: BANNER_HEIGHT,
    },
    tight: available < 320,
  };
}

/** 点到矩形命中测试 */
export function hitTest(
  px: number,
  py: number,
  rect: { x: number; y: number; w: number; h: number }
): boolean {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

/**
 * 命中测试（含扩展热区）。
 * 用于满足 §2.4「最小热区 44×44」，视觉可以更小。
 */
export function hitTestExpanded(
  px: number,
  py: number,
  rect: { x: number; y: number; w: number; h: number },
  minSize = TOUCH_MIN
): boolean {
  const dx = Math.max(0, (minSize - rect.w) / 2);
  const dy = Math.max(0, (minSize - rect.h) / 2);
  return hitTest(px, py, { x: rect.x - dx, y: rect.y - dy, w: rect.w + dx * 2, h: rect.h + dy * 2 });
}

/** 棋盘坐标 → 格子索引；返回 null 表示点在棋盘外 */
export function pointToCell(
  px: number,
  py: number,
  board: { x: number; y: number; size: number },
  n: number
): { r: number; c: number } | null {
  const cell = board.size / n;
  const rx = px - board.x;
  const ry = py - board.y;
  if (rx < 0 || ry < 0 || rx >= board.size || ry >= board.size) return null;
  return { r: Math.floor(ry / cell), c: Math.floor(rx / cell) };
}

/** 格子索引 → 屏幕坐标（左上角） */
export function cellToPoint(
  r: number,
  c: number,
  board: { x: number; y: number; size: number },
  n: number
): { x: number; y: number; size: number } {
  const cell = board.size / n;
  return { x: board.x + c * cell, y: board.y + r * cell, size: cell };
}
