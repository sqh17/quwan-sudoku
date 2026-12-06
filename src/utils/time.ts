/**
 * 计时器 —— 对齐规格书 §3.3 计时器规则矩阵
 *
 * 核心原则：**唯一真实时间源是 Date.now() 差值，不依赖帧计数。**
 * 这样在后台、低帧率、掉帧时仍然准确。
 */

const MAX_ELAPSED_SECONDS = 6 * 3600; // 单局上限 6 小时（§3.3 边界规则）

export class GameTimer {
  /** 已累计毫秒（暂停前累计的部分） */
  private accumulatedMs = 0;
  /** 本次启动时间戳；null 表示暂停中 */
  private runningSince: number | null = null;
  /** 是否已因超时被强制停止 */
  private capped = false;

  /** 从存档恢复：设定已用时并保持暂停 */
  restore(seconds: number): void {
    this.accumulatedMs = Math.max(0, seconds) * 1000;
    this.runningSince = null;
    this.capped = false;
  }

  /** 新局：归零并立即启动 */
  reset(): void {
    this.accumulatedMs = 0;
    this.runningSince = Date.now();
    this.capped = false;
  }

  /** 启动（若已在运行则无操作） */
  start(): void {
    if (this.runningSince !== null || this.capped) return;
    this.runningSince = Date.now();
  }

  /** 暂停（若已暂停则无操作） */
  pause(): void {
    if (this.runningSince === null) return;
    this.accumulatedMs += Date.now() - this.runningSince;
    this.runningSince = null;
  }

  /** 停止：暂停并返回最终秒数 */
  stop(): number {
    this.pause();
    return this.seconds();
  }

  get running(): boolean {
    return this.runningSince !== null;
  }

  /** 已用时（秒，向下取整） */
  seconds(): number {
    const total =
      this.accumulatedMs + (this.runningSince !== null ? Date.now() - this.runningSince : 0);
    return Math.floor(total / 1000);
  }

  /**
   * 每次 tick 调用：检查 6 小时上限。
   * @returns true 表示本次触发了超时保护
   */
  checkCap(): boolean {
    if (this.capped) return false;
    if (this.seconds() >= MAX_ELAPSED_SECONDS) {
      this.pause();
      this.capped = true;
      return true;
    }
    return false;
  }

  get isCapped(): boolean {
    return this.capped;
  }
}

/** 秒 → mm:ss；超过 1 小时显示 h:mm:ss */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** 秒 → 「1 分 18 秒」，用于结算文案 */
export function formatTimeCn(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} 小时 ${m} 分 ${sec} 秒`;
  if (m > 0) return `${m} 分 ${sec} 秒`;
  return `${sec} 秒`;
}

/**
 * 今日日期字符串（UTC+8）。
 *
 * ⚠️ 必须固定 UTC+8，不能用设备本地时区（规格书 §6.1）：
 * 否则用户改时区就能绕过每日挑战的防刷校验。
 */
export function todayStr(now = Date.now()): string {
  const utc8 = new Date(now + 8 * 3600 * 1000);
  const y = utc8.getUTCFullYear();
  const m = String(utc8.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc8.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
