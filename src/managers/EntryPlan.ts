/**
 * 入门教学线与自由练习池。
 *
 * 教学线（v1.2 重排）：4×4 六关 → 6×6 六关 → 自由练习，共 12 关。
 *
 * 为什么从 60 关压到 12 关：
 *   旧方案 4×4 的 20 关全是 6 空位、6×6 的 40 关几乎全是 12 空位，
 *   第 1 关和第 60 关难度几乎一样，本质是重复劳动而不是教学曲线。
 *   casual 玩家很难连做 60 局同质题，这是首日流失的主要原因。
 *
 * 为什么不是「按空位数取最简 12 道」：
 *   题库的空位分档很集中——4×4 有 20 道 6 空位、6×6 有 40 道 12 空位，
 *   直接取前 6 道会全部落在同一档（实测 6,6,6,6,6,6），
 *   只是把 60 关缩成 12 关，曲线依旧平的。
 *
 * 现在的做法：按「难度档位」取样，每档至少跨一步。
 * 档位 = 空位数，实测它与解题链深度一一对应：
 *   4×4  6 空 → 全 L1（只需唯一数）   10 空 → L2   12 空 → L2
 *   6×6 12 空 → 全 L1                 22 空 → L2   24 空 → L2
 *
 * 取样配比（4×4 共 6 关 / 6×6 共 6 关）：
 *   4×4：4 关 L1（6 空） → 2 关 L2（10 空）
 *   6×6：2 关 L1（12 空） → 2 关 L2（22 空） → 2 关 L2（24 空）
 *
 * 换题库也能自动成立：档位和配比都从数据算出来，没有硬编码题号。
 */

import type { Level, LevelBank } from './LevelBank';
import type { UserProfile } from './Storage';
import { isCleared } from './Storage';

export const ENTRY_TUTORIAL_4X4_COUNT = 6;
export const ENTRY_TUTORIAL_6X6_COUNT = 6;
export const ENTRY_TUTORIAL_TOTAL =
  ENTRY_TUTORIAL_4X4_COUNT + ENTRY_TUTORIAL_6X6_COUNT;

/**
 * 各尺寸教学关的「档位配比」：按空位数由少到多，每档取几道。
 *
 * 数字之和必须等于该尺寸的教学关数；题库某档不够时会被其余档补齐（见 pickByRamp）。
 */
const RAMP_4X4 = [4, 2]; // 6 空 ×4 → 10 空 ×2
const RAMP_6X6 = [2, 2, 2]; // 12 空 ×2 → 22 空 ×2 → 24 空 ×2

export interface EntryPlan {
  tutorial4: Level[];
  tutorial6: Level[];
  tutorial: Level[];
  practice: Level[];
}

export interface EntryProgress {
  tutorialTotal: number;
  tutorialCleared: number;
  tutorialDone: boolean;
  stage: '4x4' | '6x6' | 'practice';
  stageLabel: string;
  stageTotal: number;
  stageCleared: number;
  practiceTotal: number;
  practiceCleared: number;
  nextTutorial: Level | null;
  /** 4×4 教学完成 → 大厅「简单」档解锁 */
  easyUnlocked: boolean;
}

function levelIndex(level: Level): number {
  const match = /_(\d+)$/.exec(level.id);
  return match ? Number.parseInt(match[1], 10) : 0;
}

/** 空位数：'0' 表示空，越大越难 */
export function emptyCount(level: Level): number {
  let n = 0;
  for (let i = 0; i < level.puzzle.length; i++) if (level.puzzle[i] === '0') n++;
  return n;
}

/**
 * 按档位配比取样，结果保证空位数单调不减。
 *
 * 算法：把题目按空位数分桶（同桶按题号排序保证稳定），
 * ramp[i] 对应第 i 个「有货」的桶——即 4×4 的 ramp [4,2] 表示
 * 最简档取 4 道、次简档取 2 道。某档题不够时名额顺延给下一档。
 */
/**
 * 按档位配比取样，结果保证空位数单调不减。
 *
 * 算法：把题目按空位数分桶（同桶按题号排序保证稳定），
 * ramp[i] 绑定第 i 个桶——4×4 的 [4,2] 表示「最简档取 4 道、次简档取 2 道」。
 * 某档题不够时名额顺延给下一档；全部档位取完仍不足则按空位数继续补。
 */
function pickByRamp(levels: Level[], ramp: number[]): Level[] {
  if (levels.length === 0) return [];
  const total = ramp.reduce((a, b) => a + b, 0);

  const buckets = new Map<number, Level[]>();
  for (const level of levels) {
    const key = emptyCount(level);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(level);
    else buckets.set(key, [level]);
  }
  const keys = [...buckets.keys()].sort((a, b) => a - b);
  for (const key of keys) buckets.get(key)!.sort((a, b) => levelIndex(a) - levelIndex(b));

  const picked: Level[] = [];
  let carry = 0; // 上一档没取满、顺延到下一档的名额

  for (let i = 0; i < ramp.length; i++) {
    let want = ramp[i] + carry;
    carry = 0;
    // 从第 i 个桶开始往后找，直到名额用完
    let cursor = i;
    while (want > 0 && cursor < keys.length) {
      const bucket = buckets.get(keys[cursor])!;
      const take = Math.min(want, bucket.length);
      picked.push(...bucket.slice(0, take));
      bucket.splice(0, take);
      want -= take;
      cursor++;
    }
    carry = want; // 桶用光了还没满足 → 顺延给下一档
  }

  // 档位配比总和 > 题库可用量时，继续按空位数补足
  for (const key of keys) {
    if (picked.length >= total) break;
    const bucket = buckets.get(key)!;
    const take = Math.min(total - picked.length, bucket.length);
    picked.push(...bucket.slice(0, take));
    bucket.splice(0, take);
  }

  return picked.sort((a, b) => {
    const diff = emptyCount(a) - emptyCount(b);
    return diff !== 0 ? diff : levelIndex(a) - levelIndex(b);
  });
}

export function buildEntryPlan(bank: LevelBank): EntryPlan {
  const levels4 = bank.intro.filter((level) => level.size === 4);
  const levels6 = bank.intro.filter((level) => level.size === 6);
  const tutorial4 = pickByRamp(levels4, RAMP_4X4);
  const tutorial6 = pickByRamp(levels6, RAMP_6X6);
  const tutorialIds = new Set([...tutorial4, ...tutorial6].map((level) => level.id));

  return {
    tutorial4,
    tutorial6,
    tutorial: [...tutorial4, ...tutorial6],
    practice: bank.intro.filter((level) => !tutorialIds.has(level.id)),
  };
}

export function isTutorialLevel(bank: LevelBank, levelId: string): boolean {
  return buildEntryPlan(bank).tutorial.some((level) => level.id === levelId);
}

function clearedCount(levels: Level[], profile: UserProfile): number {
  return levels.reduce(
    (count, level) => count + (isCleared(profile, level.id, 'ENTRY') ? 1 : 0),
    0
  );
}

export function getEntryProgress(bank: LevelBank, profile: UserProfile): EntryProgress {
  const plan = buildEntryPlan(bank);
  const tutorialCleared = clearedCount(plan.tutorial, profile);
  const tutorialDone = tutorialCleared >= plan.tutorial.length;
  const nextTutorial = plan.tutorial.find(
    (level) => !isCleared(profile, level.id, 'ENTRY')
  ) ?? null;

  const easyUnlocked = clearedCount(plan.tutorial4, profile) >= plan.tutorial4.length;

  let stage: EntryProgress['stage'] = 'practice';
  let stageLabel = '自由练习';
  let stageLevels = plan.practice;

  if (nextTutorial) {
    stage = nextTutorial.size === 4 ? '4x4' : '6x6';
    stageLabel = nextTutorial.size === 4 ? '4×4 教学' : '6×6 教学';
    stageLevels = nextTutorial.size === 4 ? plan.tutorial4 : plan.tutorial6;
  }

  return {
    tutorialTotal: plan.tutorial.length,
    tutorialCleared,
    tutorialDone,
    stage,
    stageLabel,
    stageTotal: stageLevels.length,
    stageCleared: clearedCount(stageLevels, profile),
    practiceTotal: plan.practice.length,
    practiceCleared: clearedCount(plan.practice, profile),
    nextTutorial,
    easyUnlocked,
  };
}

export function pickEntryLevel(
  bank: LevelBank,
  profile: UserProfile,
  rng: () => number = Math.random
): Level | null {
  const plan = buildEntryPlan(bank);
  const progress = getEntryProgress(bank, profile);
  if (progress.nextTutorial) return progress.nextTutorial;
  if (plan.practice.length === 0) return null;

  const uncleared = plan.practice.filter(
    (level) => !isCleared(profile, level.id, 'ENTRY')
  );
  const pool = uncleared.length > 0 ? uncleared : plan.practice;
  return pool[Math.floor(rng() * pool.length)] ?? pool[0];
}
