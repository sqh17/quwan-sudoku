/**
 * 埋点上报 —— 最小可用版（规格书 §12 数据指标）
 *
 * 设计原则：
 *  1. **绝不阻断主流程**：任何异常都在本模块内吞掉，调用方不需要 try/catch。
 *  2. **可测试**：非微信环境不丢数据，而是记到内存里，测试可直接断言。
 *  3. **字段扁平**：`wx.reportEvent` 只接受字符串 / 数字，嵌套对象先摊平。
 *
 * 为什么用 `wx.reportEvent` 而不是 `wx.reportAnalytics`：
 *   reportAnalytics 是旧接口，2022 年后新开通的自定义分析只认 reportEvent；
 *   两者签名几乎一致，这里优先 reportEvent，失败再回落 reportAnalytics。
 *
 * 事件命名统一 `snake_case`，与小程序后台「自定义分析」里配置的事件名保持一致。
 */

import { HAS_WX, IS_DEV, log } from './platform';

/** 事件名 → 参数。参数值只允许 string / number，布尔会被转成 0/1。 */
export type AnalyticsParams = Record<string, string | number | boolean | undefined>;

export interface AnalyticsEvent {
  name: string;
  params: Record<string, string | number>;
  ts: number;
}

/**
 * 已上报事件的内存副本。
 *
 * 只在开发版 / 测试环境累积（避免真机上无限增长）；
 * 生产环境保持为空数组，不占内存。
 */
const buffer: AnalyticsEvent[] = [];
const BUFFER_LIMIT = 200;

/** 上报事件（永不抛错） */
export function track(name: string, params: AnalyticsParams = {}): void {
  try {
    const flat: Record<string, string | number> = {};
    for (const key of Object.keys(params)) {
      const v = params[key];
      if (v === undefined || v === null) continue;
      // wx.reportEvent 不接受布尔，统一转 0/1
      flat[key] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    }

    if (IS_DEV || !HAS_WX) {
      buffer.push({ name, params: flat, ts: Date.now() });
      if (buffer.length > BUFFER_LIMIT) buffer.shift();
    }

    if (IS_DEV) log.debug('[track]', name, flat);

    if (!HAS_WX) return;
    try {
      if (typeof wx.reportEvent === 'function') {
        wx.reportEvent(name, flat);
        return;
      }
      // 兜底：极老的基础库只有 reportAnalytics
      const legacy = (wx as unknown as { reportAnalytics?: (n: string, p: object) => void })
        .reportAnalytics;
      if (typeof legacy === 'function') legacy(name, flat);
    } catch {
      /* 上报失败不影响游戏 */
    }
  } catch {
    /* 参数异常也不能影响游戏 */
  }
}

/** 读取并清空内存中的事件（测试用） */
export function drainEvents(): AnalyticsEvent[] {
  return buffer.splice(0, buffer.length);
}

/** 只看不发（测试用）：按事件名过滤 */
export function peekEvents(name?: string): AnalyticsEvent[] {
  return name ? buffer.filter((e) => e.name === name) : [...buffer];
}

/** 清空（测试用） */
export function resetEvents(): void {
  buffer.length = 0;
}

// ---------------------------------------------------------------------------
// 六个核心事件（规格书 §12 首日留存漏斗）
//
// 漏斗：启动 → 教学完成 → 首次提示 → 通关 → 分享 → 广告
// 每个事件都带 `mode`，便于按玩法拆开看，不用再为每种玩法建一个事件名。
// ---------------------------------------------------------------------------

export type GameMode = 'ENTRY' | 'EASY' | 'MEDIUM' | 'HARD' | 'DAILY' | 'CHALLENGE';

/** ① 启动 */
export function trackLaunch(p: {
  scene?: number;
  isNewUser: boolean;
  fromShare: boolean;
  version: string;
}): void {
  track('app_launch', {
    scene: p.scene ?? -1,
    new_user: p.isNewUser,
    from_share: p.fromShare,
    version: p.version,
  });
}

/** ② 教学完成（4×4 段完成 / 全部完成） */
export function trackTutorialDone(p: {
  stage: '4x4' | 'all';
  cleared: number;
  total: number;
  seconds: number;
}): void {
  track('tutorial_done', {
    stage: p.stage,
    cleared: p.cleared,
    total: p.total,
    seconds: Math.round(p.seconds),
  });
}

/** ③ 首次提示（免费提示被使用，含是否看过引导） */
export function trackFirstHint(p: { mode: GameMode; size: number; level: number }): void {
  track('hint_first', { mode: p.mode, size: p.size, level: p.level });
}

/** ④ 通关 */
export function trackClear(p: {
  mode: GameMode;
  size: number;
  difficulty: string;
  seconds: number;
  mistakes: number;
  hints: number;
  isBest: boolean;
}): void {
  track('level_clear', {
    mode: p.mode,
    size: p.size,
    difficulty: p.difficulty,
    seconds: Math.round(p.seconds),
    mistakes: p.mistakes,
    hints: p.hints,
    best: p.isBest,
  });
}

/** ⑤ 分享点击 */
export function trackShare(p: {
  channel: 'friend' | 'timeline' | 'challenge';
  from: GameMode | 'HOME';
  result: 'ok' | 'cancel' | 'fail';
}): void {
  track('share_click', { channel: p.channel, from: p.from, result: p.result });
}

/** ⑥ 广告结果 */
export function trackAd(p: {
  type: 'rewarded' | 'interstitial' | 'banner';
  scene: string;
  result: 'ok' | 'not_ended' | 'fail';
}): void {
  track('ad_result', { type: p.type, scene: p.scene, result: p.result });
}
