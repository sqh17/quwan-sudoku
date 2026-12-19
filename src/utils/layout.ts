/**
 * 布局计算 —— 对齐规格书 §2.6
 *
 * 所有尺寸单位均为逻辑像素（px），与 Canvas 绘制坐标一致。
 * 高 DPR 适配通过 canvas.width = width * dpr + ctx.scale(dpr) 完成。
 */

import type { ScreenInfo } from './platform';
import { getMenuButtonRect } from './platform';

/** 设计 Token（§2.1 - §2.3） */
export const SPACING = [4, 8, 12, 16, 24, 32, 48] as const;
export const RADIUS = { sm: 6, md: 10, lg: 14, full: 999 } as const;
export const FONT = { xs: 12, sm: 14, md: 16, lg: 20, xl: 28 } as const;
export const TOUCH_MIN = 44;

/** 固定高度（§2.6） */
export const HUD_HEIGHT = 56;
export const TOOLBAR_HEIGHT = 64;
export const BANNER_HEIGHT = 60;
export const BANNER_GAP = 40;
export const BOARD_MARGIN_X = 24;
export const VERTICAL_PADDING = 32;
/**
 * 提示文案条预留高度（两行 68 + 8 间距 + 8 呼吸）。
 *
 * 提示条贴在工具栏上方、会盖住棋盘最后一行，所以棋盘下沿要给它留出位置。
 * 长文案会折成两行（条高 68），预留必须按最坏情况算，否则第二行会压到棋盘。
 */
export const HINT_BAR_RESERVE = 84;
/** 内容区与微信胶囊按钮下沿之间留的空隙 */
export const CAPSULE_GAP = 8;

/**
 * 键盘（数字键）—— 按键做成正方形。
 *
 * 高度不再写死：边长由屏幕宽度和键数算出来，键盘条高度 = 边长 + 上下留白，
 * 这样 9×9 的键盘比原来（96）矮很多，多出来的高度让给棋盘。
 */
export const KEYPAD_MARGIN_X = 12;
export const KEYPAD_GAP = 3;
/** 按键边长上限：4×4 时按宽度算会到 80+，封顶避免变成一块巨砖 */
export const KEY_SIDE_MAX = 64;
/** 键盘条上下留白 */
export const KEYPAD_PADDING = 10;
/**
 * 安卓底部导航条 / 手势区最小留白。
 *
 * 安卓上 `safeArea.bottom` 经常等于 `windowHeight`（系统没有把它报成安全区），
 * 于是 `safeBottom = 0`，数字键直接贴到屏幕底边、被导航条压住。
 * 真机上必须兜底留一段，iOS 的 home indicator 已经由 safeArea 覆盖，不额外加。
 */
export const ANDROID_BOTTOM_INSET = 20;

export interface Layout {
  /** 屏幕逻辑尺寸 */
  screenW: number;
  screenH: number;
  dpr: number;

  /**
   * 安全区顶部偏移。
   *
   * 不只算状态栏，还要算微信右上角胶囊按钮（「···」「○」）：
   * 胶囊由微信绘制、永远在最上层，canvas 盖不住它，
   * 所以 HUD / 大厅右上角按钮都必须从它下方开始，
   * 否则就是「设置和排行榜被微信自带的盖住」。
   */
  safeTop: number;
  /** 胶囊按钮下沿（取不到时为 0），调试与测试用 */
  capsuleBottom: number;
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

  const capsule = getMenuButtonRect();
  const capsuleBottom = capsule ? Math.ceil(capsule.bottom) : 0;
  // 胶囊下方再留 8px 呼吸空间，避免按钮紧贴胶囊下沿看起来像被压着
  const safeTop = Math.max(
    info.safeArea.top,
    info.statusBarHeight,
    capsuleBottom > 0 ? capsuleBottom + CAPSULE_GAP : 0
  );
  // 安卓真机：safeArea.bottom 常常等于 windowHeight，系统导航条没被报进来，
  // 键盘会贴着屏幕底边、被导航条盖住。这里按平台兜底一段留白。
  const reportedSafeBottom = Math.max(0, screenH - info.safeArea.bottom);
  const isAndroid = info.platform === 'android';
  const safeBottom = isAndroid
    ? Math.max(reportedSafeBottom, ANDROID_BOTTOM_INSET)
    : reportedSafeBottom;
  const safeHeight = screenH - safeTop - safeBottom;

  // 键盘边长与键盘条高度（先算，后面算棋盘可用高度要用到）
  const keypadW = screenW - KEYPAD_MARGIN_X * 2;
  const keySlotW = (keypadW - KEYPAD_GAP * (n - 1)) / n;
  const keySide = Math.min(keySlotW, KEY_SIDE_MAX);
  const keypadH = keySide + KEYPAD_PADDING * 2;

  // 可用高度：底部要为提示条留位；只有真的接了 Banner 广告才额外预留广告条
  let available = safeHeight - HUD_HEIGHT - TOOLBAR_HEIGHT - keypadH - VERTICAL_PADDING;
  available -= HINT_BAR_RESERVE;
  if (withBanner) available -= BANNER_HEIGHT + BANNER_GAP;

  // 棋盘边长
  //
  // 原来是 `available * 0.58`，系数过于保守：在 390×844 上棋盘只有 252px
  // （宽度的 65%），上下留出两百多像素空白，而数独盘面本该是页面主体。
  // 改成接近吃满可用高度，真正的上限交给「屏幕宽度 - 两侧留白」，
  // 这样 9×9 的格子从 28px 变成 38px，点选精度和观感都提升。
  let size = Math.min(screenW - BOARD_MARGIN_X * 2, available * 0.94);
  size = Math.floor(size / 2) * 2; // 取整到偶数，保证格子等分
  size = Math.max(size, 200); // 下限保护

  // 垂直居中：棋盘在 HUD 与工具栏之间
  const boardAreaTop = safeTop + HUD_HEIGHT;
  const boardAreaBottom = screenH - safeBottom - (withBanner ? BANNER_HEIGHT + BANNER_GAP : 0) - keypadH - TOOLBAR_HEIGHT;
  const boardAreaH = boardAreaBottom - boardAreaTop;
  let boardY = boardAreaTop + Math.max(0, (boardAreaH - size) / 2);
  // 提示条位保底：居中后若会压到提示条，就整体上移
  const boardMaxY = boardAreaBottom - HINT_BAR_RESERVE - size;
  if (boardY > boardMaxY) boardY = boardMaxY;

  const boardX = Math.round((screenW - size) / 2);

  // 工具栏紧贴键盘上方
  const keypadY = screenH - safeBottom - (withBanner ? BANNER_HEIGHT + BANNER_GAP : 0) - keypadH;
  const toolbarY = keypadY - TOOLBAR_HEIGHT;

  // 键盘：n 个正方形键一行，整行水平居中
  const keyRowW = keySide * n + KEYPAD_GAP * (n - 1);
  const keyStartX = (screenW - keyRowW) / 2;
  const keyRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (let i = 0; i < n; i++) {
    keyRects.push({
      x: keyStartX + i * (keySide + KEYPAD_GAP),
      y: keypadY + KEYPAD_PADDING,
      w: keySide,
      h: keySide,
    });
  }

  return {
    screenW,
    screenH,
    dpr,
    safeTop,
    capsuleBottom,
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
      x: KEYPAD_MARGIN_X,
      y: keypadY,
      w: keypadW,
      h: keypadH,
      keyW: keySide,
      keyH: keySide,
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
