/**
 * 本地存储 —— 对齐规格书 §4（Schema）与 §13（降级策略）
 *
 * 设计原则：
 *  1. 所有 wx.getStorageSync / setStorageSync 都包 try/catch，失败不抛
 *  2. 读取失败一律返回默认值，视为新用户（§13 #2）
 *  3. 写入失败时清理最旧的棋盘存档后重试 1 次（§13 #1）
 *  4. 不收集任何个人信息，只存本机游戏进度
 */

import { HAS_WX, log, toast } from '../utils/platform';

// ---------------------------------------------------------------------------
// 存储 Key（§4.1）
// ---------------------------------------------------------------------------
export const KEYS = {
  SCHEMA_VERSION: 'SCHEMA_VERSION',
  USER_PROFILE: 'USER_PROFILE_V1',
  SAVED_ENTRY: 'SAVED_BOARD_ENTRY',
  SAVED_EASY: 'SAVED_BOARD_EASY',
  SAVED_MEDIUM: 'SAVED_BOARD_MEDIUM',
  SAVED_HARD: 'SAVED_BOARD_HARD',
  SAVED_DAILY: 'SAVED_BOARD_DAILY',
  SAVED_CHALLENGE: 'SAVED_BOARD_CHALLENGE',
  DAILY_RECORDS: 'DAILY_RECORDS_V1',
  AD_STATE: 'AD_STATE_V1',
} as const;

export type Difficulty = 'ENTRY' | 'EASY' | 'MEDIUM' | 'HARD';
export type BoardMode = Difficulty | 'DAILY' | 'CHALLENGE';

export const SAVE_KEY_BY_MODE: Record<BoardMode, string> = {
  ENTRY: KEYS.SAVED_ENTRY,
  EASY: KEYS.SAVED_EASY,
  MEDIUM: KEYS.SAVED_MEDIUM,
  HARD: KEYS.SAVED_HARD,
  DAILY: KEYS.SAVED_DAILY,
  CHALLENGE: KEYS.SAVED_CHALLENGE,
};

export const CURRENT_SCHEMA_VERSION = 2;

// ---------------------------------------------------------------------------
// Schema 定义（§4.2 / §4.3）
// ---------------------------------------------------------------------------
export interface UserProfile {
  schemaVersion: number;
  /** 每档已通关 levelId 位图，'1' 表示已通关。长度 = 该档题量 */
  clearedBits: Record<Difficulty, string>;
  /** 每档最快用时（秒），0 表示暂无 */
  bestTimes: Record<Difficulty, number>;
  unlockedThemes: string[];
  currentTheme: string;
  currentSymbol: SymbolKind;
  soundOn: boolean;
  vibrateOn: boolean;
  /** 累计通关总局数（含每日挑战），排行榜用 */
  totalCleared: number;
  /**
   * 是否已看过「提示是教思路、不是给答案」的首次引导。
   *
   * 玩家第一次点提示时弹出一次，看过即置 true 永不再现。
   * 放在 Profile 而不是 BoardSnapshot 里，是因为它属于账号级的一次性教育，
   * 跨局、跨难度都只该出现一次。
   */
  hintCoachShown: boolean;
  /** 是否跳过了首局三步操作教学，跳过状态跨局持久化 */
  tutorialGuideSkipped: boolean;
  /** 是否完成过 4×4 唯一余数操作教学 */
  uniqueGuideSeen: boolean;
  /** 是否完成过 6×6 排除法操作教学 */
  exclusionGuideSeen: boolean;
}

export type SymbolKind = 'NUMBER' | 'ANIMAL' | 'PLANET' | 'FRUIT';

export interface SavedBoardSnapshot {
  levelId: string;
  difficulty: BoardMode;
  /** 仅 DAILY 使用 */
  dateStr?: string;
  size: 4 | 6 | 9;
  /** 长度 size²，0 = 空 */
  currentGrid: number[];
  /** 长度 size²，每项为候选数数组 */
  notesGrid: number[][];
  elapsedSeconds: number;
  heartsLeft: number;
  /** 免费提示是否已用（§5.4：撤销/重玩都不返还） */
  freeHintUsed: boolean;
  savedAt: number;
  /** 仅 CHALLENGE 使用 */
  challenge?: { opponentSeconds: number; bankVersion: string };
}

export interface DailyRecords {
  /** 已完成的日期（YYYY-MM-DD），最多保留 400 条 */
  completedDates: string[];
  /** 已记录的最晚日期，用于防改时间往前补签 */
  maxCompletedDateStr: string;
  /**
   * 每日完成用时（秒），键为 YYYY-MM-DD，同日重玩取更快的。
   *
   * 通关时 `clearBoard('DAILY')` 会删掉存档，所以「查看成绩」回看盘面时
   * 只能从这里拿用时；没有这个字段就只剩一个空盘可看。
   */
  dailyTimes: Record<string, number>;
}

/**
 * 广告状态 —— 严格对齐 §4.2
 *
 * 频控依赖这三个字段，必须落盘（§9.4）：否则杀进程重进即可重置频控、刷爆插屏，
 * 这是最常见的违规操作。
 */
export interface AdState {
  /** 累计局数，用于「前 3 局不弹」 */
  totalGamesPlayed: number;
  /** 距上次插屏已过局数，用于「至少间隔 2 局」 */
  gamesSinceLastInterstitial: number;
  /** 上次任意广告结束时间戳，用于「≥ 60 秒」闸门 */
  lastAdEndTs: number;
  /** 当日激励视频次数（仅统计，不限制） */
  rewardedCountToday: number;
  /** 统计日期 YYYY-MM-DD，跨日重置 rewardedCountToday */
  statDate: string;
}

// ---------------------------------------------------------------------------
// 默认值
// ---------------------------------------------------------------------------
export function defaultProfile(): UserProfile {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    clearedBits: { ENTRY: '', EASY: '', MEDIUM: '', HARD: '' },
    bestTimes: { ENTRY: 0, EASY: 0, MEDIUM: 0, HARD: 0 },
    unlockedThemes: ['paper', 'white'],
    currentTheme: 'paper',
    currentSymbol: 'NUMBER',
    soundOn: true,
    vibrateOn: true,
    totalCleared: 0,
    hintCoachShown: false,
    tutorialGuideSkipped: false,
    uniqueGuideSeen: false,
    exclusionGuideSeen: false,
  };
}

export function defaultDailyRecords(): DailyRecords {
  return { completedDates: [], maxCompletedDateStr: '', dailyTimes: {} };
}

export function defaultAdState(dateStr: string): AdState {
  return {
    totalGamesPlayed: 0,
    // 从 0 开始：前 3 局不弹插屏，第 4 局结束才允许弹（§9.4 新玩家保护）
    gamesSinceLastInterstitial: 0,
    lastAdEndTs: 0,
    rewardedCountToday: 0,
    statDate: dateStr,
  };
}

// ---------------------------------------------------------------------------
// 底层读写
// ---------------------------------------------------------------------------
const memoryStore = new Map<string, unknown>();
const warnedReadFailures = new Set<string>();
const warnedWriteFailures = new Set<string>();
/** 非容量错误只提示一次，避免频繁弹 Toast 打断玩家 */
let storageFallbackNotified = false;

function notifyStorageFallback(): void {
  if (storageFallbackNotified) return;
  storageFallbackNotified = true;
  toast('本地存储暂不可用，本次进度仅保留在当前会话');
}

function errorText(error: unknown): string {
  return String((error as { errMsg?: string })?.errMsg ?? error).toLowerCase();
}

function isQuotaError(error: unknown): boolean {
  return /exceed|quota|limit|full|size/.test(errorText(error));
}

function rawGet<T>(key: string): T | null {
  if (!HAS_WX) return (memoryStore.get(key) as T | undefined) ?? null;
  try {
    const v = wx.getStorageSync(key);
    if (v === '' || v === undefined || v === null) {
      return (memoryStore.get(key) as T | undefined) ?? null;
    }
    warnedReadFailures.delete(key);
    memoryStore.set(key, v);
    return v as T;
  } catch (e) {
    if (!warnedReadFailures.has(key)) {
      warnedReadFailures.add(key);
      log.warn('读取存储失败，使用内存缓存', key, e);
    }
    return (memoryStore.get(key) as T | undefined) ?? null;
  }
}

/** 写入；仅容量不足时清理最旧棋盘存档后重试一次（§13 #1） */
function rawSet(key: string, value: unknown): boolean {
  memoryStore.set(key, value);
  if (!HAS_WX) return false;
  try {
    wx.setStorageSync(key, value);
    warnedWriteFailures.delete(key);
    return true;
  } catch (e) {
    if (!isQuotaError(e)) {
      notifyStorageFallback();
      if (!warnedWriteFailures.has(key)) {
        warnedWriteFailures.add(key);
        log.warn('本地存储暂不可用，本次会话使用内存缓存', key, e);
      }
      return false;
    }

    log.warn('本地存储空间不足，尝试清理旧存档后重试', key, e);
    pruneOldestBoardSave();
    try {
      wx.setStorageSync(key, value);
      warnedWriteFailures.delete(key);
      return true;
    } catch (e2) {
      notifyStorageFallback();
      if (!warnedWriteFailures.has(key)) {
        warnedWriteFailures.add(key);
        log.warn('存储清理后仍写入失败，本次会话使用内存缓存', key, e2);
      }
      return false;
    }
  }
}

function rawRemove(key: string): void {
  memoryStore.delete(key);
  if (!HAS_WX) return;
  try {
    wx.removeStorageSync(key);
  } catch {
    /* 静默 */
  }
}

/** 删除最旧的棋盘存档（按 savedAt） */
function pruneOldestBoardSave(): void {
  const boardKeys = [
    KEYS.SAVED_ENTRY,
    KEYS.SAVED_EASY,
    KEYS.SAVED_MEDIUM,
    KEYS.SAVED_HARD,
    KEYS.SAVED_DAILY,
    KEYS.SAVED_CHALLENGE,
  ];
  let oldestKey: string | null = null;
  let oldestAt = Infinity;
  for (const k of boardKeys) {
    const snap = rawGet<SavedBoardSnapshot>(k);
    if (snap && typeof snap.savedAt === 'number' && snap.savedAt < oldestAt) {
      oldestAt = snap.savedAt;
      oldestKey = k;
    }
  }
  if (oldestKey) {
    rawRemove(oldestKey);
    log.info('已清理最旧存档', oldestKey);
  }
}

// ---------------------------------------------------------------------------
// 用户档案
// ---------------------------------------------------------------------------
export function loadProfile(): UserProfile {
  const raw = rawGet<UserProfile>(KEYS.USER_PROFILE);
  if (!raw) return defaultProfile();
  return migrateProfile(raw);
}

/**
 * 存储里是否还没有用户档案（真正的首次启动）。
 *
 * 为什么需要单独判断：`loadProfile()` 在存储为空时会返回 `defaultProfile()`，
 * 而 `defaultProfile().schemaVersion` 是有值的。所以调用方不能用
 * `if (!loadProfile().schemaVersion)` 来判断「需要初始化」——那永远为 false。
 */
export function storageHasNoProfile(): boolean {
  return rawGet<UserProfile>(KEYS.USER_PROFILE) === null;
}

export function saveProfile(p: UserProfile): boolean {
  return rawSet(KEYS.USER_PROFILE, p);
}

/** v1 → v2 迁移：补齐 clearedBits 等新字段（§4.4） */
function migrateProfile(raw: Partial<UserProfile>): UserProfile {
  const base = defaultProfile();
  const merged: UserProfile = {
    ...base,
    ...raw,
    clearedBits: { ...base.clearedBits, ...(raw.clearedBits ?? {}) },
    bestTimes: { ...base.bestTimes, ...(raw.bestTimes ?? {}) },
    schemaVersion: CURRENT_SCHEMA_VERSION,
  };
  // 兜底：旧版可能没有 unlockedThemes
  if (!Array.isArray(merged.unlockedThemes) || merged.unlockedThemes.length === 0) {
    merged.unlockedThemes = base.unlockedThemes;
  }
  // 兜底：旧档没有 hintCoachShown，视为未看过（老玩家也值得看一次）
  if (typeof merged.hintCoachShown !== 'boolean') {
    merged.hintCoachShown = base.hintCoachShown;
  }
  if (typeof merged.tutorialGuideSkipped !== 'boolean') {
    merged.tutorialGuideSkipped = base.tutorialGuideSkipped;
  }
  if (typeof merged.uniqueGuideSeen !== 'boolean') {
    merged.uniqueGuideSeen = base.uniqueGuideSeen;
  }
  if (typeof merged.exclusionGuideSeen !== 'boolean') {
    merged.exclusionGuideSeen = base.exclusionGuideSeen;
  }
  return merged;
}

// ---------------------------------------------------------------------------
// 棋盘存档
// ---------------------------------------------------------------------------
export function loadBoard(mode: BoardMode): SavedBoardSnapshot | null {
  return rawGet<SavedBoardSnapshot>(SAVE_KEY_BY_MODE[mode]);
}

export function saveBoard(snap: SavedBoardSnapshot): boolean {
  return rawSet(SAVE_KEY_BY_MODE[snap.difficulty], snap);
}

export function clearBoard(mode: BoardMode): void {
  rawRemove(SAVE_KEY_BY_MODE[mode]);
}

// ---------------------------------------------------------------------------
// 每日记录
// ---------------------------------------------------------------------------
export function loadDailyRecords(): DailyRecords {
  const raw = rawGet<DailyRecords>(KEYS.DAILY_RECORDS);
  if (!raw) return defaultDailyRecords();
  // 旧档没有 dailyTimes（该字段是后加的），补齐以免调用方到处判空
  if (!raw.dailyTimes || typeof raw.dailyTimes !== 'object') {
    return { ...raw, dailyTimes: {} };
  }
  return raw;
}

export function saveDailyRecords(r: DailyRecords): boolean {
  return rawSet(KEYS.DAILY_RECORDS, r);
}

// ---------------------------------------------------------------------------
// 广告状态
// ---------------------------------------------------------------------------
export function loadAdState(today: string): AdState {
  const raw = rawGet<AdState>(KEYS.AD_STATE);
  if (!raw) return defaultAdState(today);
  // 旧版本把初值写成 99（等于首局就放开间隔闸门），迁移为 0，
  // 否则老玩家（尤其灰度测试账号）会绕过「前 3 局不弹」。
  const sinceLast = raw.gamesSinceLastInterstitial >= 99 ? 0 : raw.gamesSinceLastInterstitial;
  // 跨日只重置当日激励计数，其余闸门字段保留（它们与日期无关）
  if (raw.statDate !== today) {
    return { ...raw, gamesSinceLastInterstitial: sinceLast, rewardedCountToday: 0, statDate: today };
  }
  return sinceLast === raw.gamesSinceLastInterstitial
    ? raw
    : { ...raw, gamesSinceLastInterstitial: sinceLast };
}

export function saveAdState(s: AdState): boolean {
  return rawSet(KEYS.AD_STATE, s);
}

// ---------------------------------------------------------------------------
// 进度位图工具
// ---------------------------------------------------------------------------
/** 读取某档的已通关位图 */
export function getClearedBits(p: UserProfile, d: Difficulty): string {
  return p.clearedBits[d] ?? '';
}

/** 是否已通关某个 levelId（格式 "MEDIUM_042"） */
export function isCleared(p: UserProfile, levelId: string, d: Difficulty): boolean {
  const idx = parseLevelIndex(levelId);
  if (idx < 0) return false;
  const bits = getClearedBits(p, d);
  return bits[idx] === '1';
}

/** 标记通关，返回是否为新通关 */
export function markCleared(p: UserProfile, levelId: string, d: Difficulty, total: number): boolean {
  const idx = parseLevelIndex(levelId);
  if (idx < 0 || idx >= total) return false;
  let bits = getClearedBits(p, d);
  if (bits.length < total) bits = bits.padEnd(total, '0');
  if (bits[idx] === '1') return false;
  p.clearedBits[d] = bits.slice(0, idx) + '1' + bits.slice(idx + 1);
  return true;
}

/** 统计某档通关数 */
export function countCleared(p: UserProfile, d: Difficulty): number {
  const bits = getClearedBits(p, d);
  let n = 0;
  for (let i = 0; i < bits.length; i++) if (bits[i] === '1') n++;
  return n;
}

/** "MEDIUM_042" → 41（0-based）；解析失败返回 -1 */
export function parseLevelIndex(levelId: string): number {
  const m = /_(\d+)$/.exec(levelId);
  if (!m) return -1;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n - 1 : -1;
}
