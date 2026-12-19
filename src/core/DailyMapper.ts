/**
 * 每日挑战映射 —— 对齐规格书 §6.1 / §6.3
 *
 * ⚠️ 这个文件有过两次 P0 级错误，改动前务必读完全部注释：
 *
 *  错误 1（V1.0）：`new Date(`${todayStr}T00:00:00+08:00`).getTime() - 8*3600*1000`
 *    → getTime() 返回的已是 UTC 时间戳，再减 8 小时 = 减两次，
 *      基准日算出 dayOffset = -1，整体错一天。
 *
 *  错误 2（V1.0）：`weekdayIdx = dayOffset % 7`
 *    → 隐含假设「基准日是周一」，而 2026-01-01 实际是周四，
 *      导致全部难度偏移 3 天（周六→MEDIUM、周一→MEDIUM）。
 *
 * 现在的做法：
 *  - 用 Date.UTC(y, m-1, d) 构造纯日期时间戳，全流程不引入时区
 *  - 用 (getUTCDay() + 6) % 7 取真实星期，周一为 0
 *  - todayStr 固定按 UTC+8 计算，不用设备本地时区
 */

import type { Level, LevelBank } from '../managers/LevelBank';
import type { DailyRecords } from '../managers/Storage';
import { todayStr } from '../utils/time';

const BASE_UTC = Date.UTC(2026, 0, 1); // 基准日（纯日历日期）
const DAY_MS = 86400000;
const CYCLE = 364; // 52 周，7 的整数倍

export type DailyDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

/** 周一..周日 → 难度 */
const WEEKDAY_DIFFICULTY: DailyDifficulty[] = [
  'EASY', // 周一
  'EASY', // 周二
  'MEDIUM', // 周三
  'MEDIUM', // 周四
  'MEDIUM', // 周五
  'HARD', // 周六
  'HARD', // 周日
];

/** 周内第几天 → 该难度池内的偏移 */
const WEEKDAY_OFFSET = [0, 1, 0, 1, 2, 0, 1];

/** 各池每周期题量（52 周） */
const POOL_SIZE: Record<DailyDifficulty, number> = {
  EASY: 104,
  MEDIUM: 156,
  HARD: 104,
};

const WEEKDAY_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export interface DailySelection {
  level: Level;
  /** 'EASY' | 'MEDIUM' | 'HARD' */
  difficulty: DailyDifficulty;
  /** 中文难度名 */
  difficultyLabel: string;
  /** 星期索引，0 = 周一 */
  weekdayIdx: number;
  weekdayLabel: string;
  /** 日期串 YYYY-MM-DD（UTC+8） */
  dateStr: string;
}

/**
 * 取指定日期的每日挑战题目。
 * @param dateStr YYYY-MM-DD（UTC+8）
 */
export function getDailyLevel(bank: LevelBank, dateStr = todayStr()): DailySelection | null {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return null;
  const [y, m, d] = parts;

  const ts = Date.UTC(y, m - 1, d); // 纯日期时间戳，不混入时区
  const dayOffset = Math.round((ts - BASE_UTC) / DAY_MS);
  const dayIndex = ((dayOffset % CYCLE) + CYCLE) % CYCLE; // 0..363

  // 真实星期，0 = 周一 .. 6 = 周日
  const weekdayIdx = (new Date(ts).getUTCDay() + 6) % 7;

  const difficulty = WEEKDAY_DIFFICULTY[weekdayIdx];
  const week = Math.floor(dayIndex / 7); // 0..51
  const perWeek = POOL_SIZE[difficulty] / 52; // 2 / 3 / 2
  const idx = week * perWeek + WEEKDAY_OFFSET[weekdayIdx];

  const pool = bank.daily[difficulty.toLowerCase() as 'easy' | 'medium' | 'hard'];
  if (!pool || pool.length === 0) return null;

  return {
    level: pool[idx % pool.length],
    difficulty,
    difficultyLabel: difficulty === 'EASY' ? '简单' : difficulty === 'MEDIUM' ? '中等' : '困难',
    weekdayIdx,
    weekdayLabel: WEEKDAY_CN[weekdayIdx],
    dateStr,
  };
}

/**
 * 该日每日挑战是否启用红心（§6.2：跟随当天难度）。
 * 周一/周二为 EASY，无红心。
 */
export function dailyHeartsFor(difficulty: DailyDifficulty): number {
  return difficulty === 'EASY' ? 0 : 3;
}

/**
 * 防改时间校验（§6.3）。
 *
 * - 往前调时间补签 → todayStr < maxStr → 拒绝
 * - 往后调时间刷未来 → 允许，但 maxStr 被污染到未来，中间日期永久无法点亮
 * - 同日重复通关 → 允许，但不重复计入
 */
export function canRecordDaily(todayDateStr: string, rec: DailyRecords): boolean {
  const maxStr = rec.maxCompletedDateStr || '';
  if (maxStr === '') return true; // 首次
  if (todayDateStr === maxStr) return true; // 重复完成今日
  return todayDateStr > maxStr; // 字典序比较，YYYY-MM-DD 天然可比
}

/**
 * 记录一次每日挑战完成。返回是否成功记录（false = 被防刷拦截）。
 * 同日重复完成不重复计入，但仍返回 true（允许重玩）。
 */
export function recordDailyCompletion(
  todayDateStr: string,
  rec: DailyRecords,
  seconds = 0
): { ok: boolean; isNew: boolean; records: DailyRecords } {
  // 用时单独更新：即使今天已经完成过（isNew=false），重玩刷新更快成绩也要记下来，
  // 否则「查看成绩」永远显示第一次的用时。
  const times = { ...(rec.dailyTimes ?? {}) };
  if (seconds > 0) {
    const prev = times[todayDateStr];
    times[todayDateStr] = prev && prev > 0 ? Math.min(prev, Math.round(seconds)) : Math.round(seconds);
  }

  if (!canRecordDaily(todayDateStr, rec)) {
    return { ok: false, isNew: false, records: rec };
  }
  const isNew = !rec.completedDates.includes(todayDateStr);
  if (!isNew) return { ok: true, isNew: false, records: { ...rec, dailyTimes: times } };

  const completedDates = [...rec.completedDates, todayDateStr].sort();
  // 最多保留 400 条，避免无限增长
  if (completedDates.length > 400) completedDates.splice(0, completedDates.length - 400);

  // 用时表跟着 completedDates 一起裁剪，否则它会无限增长
  const kept = new Set(completedDates);
  const prunedTimes: Record<string, number> = {};
  for (const d of Object.keys(times)) {
    if (kept.has(d)) prunedTimes[d] = times[d];
  }

  const maxCompletedDateStr =
    todayDateStr > rec.maxCompletedDateStr ? todayDateStr : rec.maxCompletedDateStr;

  return {
    ok: true,
    isNew: true,
    records: { ...rec, completedDates, maxCompletedDateStr, dailyTimes: prunedTimes },
  };
}

/**
 * 连续完成天数（截止 todayDateStr 往前数）。
 * 用于大厅显示「已连续 N 天」。
 */
export function currentStreak(rec: DailyRecords, todayDateStr = todayStr()): number {
  const set = new Set(rec.completedDates);
  const [y, m, d] = todayDateStr.split('-').map(Number);
  let ts = Date.UTC(y, m - 1, d);
  let streak = 0;
  // 今天没完成则从昨天开始数（连续未断，只是今天还没玩）
  if (!set.has(todayDateStr)) ts -= DAY_MS;

  for (let i = 0; i < 400; i++) {
    const dt = new Date(ts);
    const s = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
    if (!set.has(s)) break;
    streak++;
    ts -= DAY_MS;
  }
  return streak;
}
