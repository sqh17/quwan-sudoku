/**
 * 平台适配层 —— 屏蔽 wx API 差异与降级（规格书 §13）
 *
 * 所有对 wx.* 的直接调用都应收敛到这里，便于：
 *  1. 在开发者工具 / 真机 / 单测环境下走不同分支
 *  2. 统一 try/catch，避免单个 API 失败拖垮整个游戏
 */

/** 编译期注入（esbuild define），开发构建为 true */
declare const __DEV__: boolean;

export const IS_DEV: boolean = typeof __DEV__ !== 'undefined' ? __DEV__ : false;

/** 是否存在微信环境 */
export const HAS_WX: boolean = typeof wx !== 'undefined';

export interface ScreenInfo {
  /** 逻辑像素宽高（px） */
  width: number;
  height: number;
  /** 设备像素比 */
  pixelRatio: number;
  /** 安全区（刘海屏 / 底部指示条） */
  safeArea: { top: number; left: number; right: number; bottom: number; width: number; height: number };
  /** 状态栏高度 */
  statusBarHeight: number;
  /** 屏幕圆角（部分机型有） */
  safeAreaTop: number;
  platform: string;
}

/**
 * 获取屏幕信息。
 * 降级链：getWindowInfo → getSystemInfoSync → 兜底常量（§13 #4）
 */
export function getScreenInfo(): ScreenInfo {
  const fallback: ScreenInfo = {
    width: 375,
    height: 667,
    pixelRatio: 2,
    safeArea: { top: 0, left: 0, right: 375, bottom: 667, width: 375, height: 667 },
    statusBarHeight: 20,
    safeAreaTop: 0,
    platform: 'unknown',
  };

  if (!HAS_WX) return fallback;

  try {
    if (typeof wx.getWindowInfo === 'function') {
      const w = wx.getWindowInfo();
      return {
        width: w.windowWidth,
        height: w.windowHeight,
        pixelRatio: w.pixelRatio,
        safeArea: w.safeArea ?? fallback.safeArea,
        statusBarHeight: w.statusBarHeight ?? fallback.statusBarHeight,
        safeAreaTop: w.safeArea?.top ?? 0,
        platform: (w as unknown as { platform?: string }).platform ?? 'unknown',
      };
    }
  } catch {
    /* 继续降级 */
  }

  try {
    const s = wx.getSystemInfoSync();
    return {
      width: s.windowWidth,
      height: s.windowHeight,
      pixelRatio: s.pixelRatio,
      safeArea: s.safeArea ?? fallback.safeArea,
      statusBarHeight: s.statusBarHeight ?? fallback.statusBarHeight,
      safeAreaTop: s.safeArea?.top ?? 0,
      platform: s.platform,
    };
  } catch {
    return fallback;
  }
}

/** 轻震动，失败静默（§13 #5） */
export function vibrateShort(type: 'light' | 'medium' | 'heavy' = 'light'): void {
  if (!HAS_WX) return;
  try {
    wx.vibrateShort({ type });
  } catch {
    /* 静默 */
  }
}

/** 是否运行在微信开发者工具模拟器 */
export function isDevtools(): boolean {
  if (!HAS_WX) return false;
  try {
    return wx.getSystemInfoSync().platform === 'devtools';
  } catch {
    return false;
  }
}

export interface MenuButtonRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

/**
 * 微信右上角胶囊按钮（「···」和「○」）的位置。
 *
 * 胶囊由微信自己绘制，永远在最上层，**无法被 canvas 覆盖**。
 * 所以顶部任何自绘按钮都必须让到它下面，否则会像被"盖住"一样点不到。
 *
 * @returns 取不到时返回 null（非微信环境 / 极老基础库）
 */
export function getMenuButtonRect(): MenuButtonRect | null {
  if (!HAS_WX) return null;
  try {
    const r = wx.getMenuButtonBoundingClientRect?.();
    if (!r) return null;
    // 开发者工具早期版本会返回全 0，视为无效
    if (!(r.width > 0) || !(r.height > 0)) return null;
    return r;
  } catch {
    return null;
  }
}

/** 创建主 Canvas。小游戏首次 createCanvas 即上屏画布。 */
export function createMainCanvas(): Canvas {
  if (!HAS_WX) {
    throw new Error('非微信环境，无法创建 Canvas');
  }
  return wx.createCanvas() as unknown as Canvas;
}

export interface LaunchQuery {
  /** 同题挑战参数（§10.2）：ch=levelId, t=对手用时, bv=题库版本 */
  ch?: string;
  t?: string;
  bv?: string;
  /** 开发版调试参数，生产环境会被忽略 */
  devEntry?: string;
  devSave?: string;
  /** 场景值（渠道分析） */
  scene?: number;
}

/** 解析启动参数（§3.4） */
export function getLaunchQuery(): LaunchQuery {
  if (!HAS_WX) return {};
  try {
    const opts = wx.getLaunchOptionsSync();
    const q = (opts.query ?? {}) as Record<string, string>;
    return {
      ch: q.ch,
      t: q.t,
      bv: q.bv,
      devEntry: q.devEntry,
      devSave: q.devSave,
      scene: opts.scene,
    };
  } catch {
    return {};
  }
}

/** 显示提示（Toast），失败静默 */
export function toast(title: string, duration = 1500): void {
  if (!HAS_WX) return;
  try {
    wx.showToast({ title, icon: 'none', duration });
  } catch {
    /* 静默 */
  }
}

/** 日志：生产构建下 debug 级不输出 */
export const log = {
  debug: (...args: unknown[]) => {
    if (IS_DEV) console.log('[debug]', ...args);
  },
  info: (...args: unknown[]) => console.log('[info]', ...args),
  warn: (...args: unknown[]) => console.warn('[warn]', ...args),
  error: (...args: unknown[]) => console.error('[error]', ...args),
};
