/**
 * 题库加载 —— 对齐规格书 §8.3 输出格式与 §13 #3 降级策略
 *
 * 数据格式（由 tools/generate_levels.py 生成）：
 *   intro/easy/medium/hard.json: { version, difficulty, levels: Level[] }
 *   daily.json:                  { version, pools: { easy, medium, hard } }
 */

import { log } from '../utils/platform';
import type { Difficulty } from '../managers/Storage';

export interface Level {
  id: string;
  size: 4 | 6 | 9;
  maxLevel: number;
  /** 无分隔符字符串，'0' 表示空 */
  puzzle: string;
  solution: string;
}

interface BucketFile {
  version: number;
  difficulty?: number;
  levels: Level[];
  pools?: Record<string, Level[]>;
}

export type DailyPool = 'easy' | 'medium' | 'hard';

export interface LevelBank {
  intro: Level[];
  easy: Level[];
  medium: Level[];
  hard: Level[];
  daily: Record<DailyPool, Level[]>;
  /** 题库版本（取 version 字段），用于同题挑战的参数校验 */
  version: string;
}

const FILES: Array<{ key: keyof Omit<LevelBank, 'version' | 'daily'>; path: string }> = [
  { key: 'intro', path: 'assets/levels/intro.json' },
  { key: 'easy', path: 'assets/levels/easy.json' },
  { key: 'medium', path: 'assets/levels/medium.json' },
  { key: 'hard', path: 'assets/levels/hard.json' },
];

/** 加载单个 JSON，失败返回 null */
function readJson<T>(path: string): Promise<T | null> {
  return new Promise((resolve) => {
    const fs = (wx as unknown as { getFileSystemManager?: () => WechatMiniprogram.FileSystemManager })
      .getFileSystemManager?.();
    if (!fs) {
      resolve(null);
      return;
    }
    fs.readFile({
      filePath: path,
      encoding: 'utf8',
      success: (res) => {
        try {
          resolve(JSON.parse(res.data as string) as T);
        } catch (e) {
          log.error('JSON 解析失败', path, e);
          resolve(null);
        }
      },
      fail: (err) => {
        log.error('读取文件失败', path, err);
        resolve(null);
      },
    });
  });
}

/**
 * 加载全部题库。
 * 失败时重试 1 次（§13 #3）；仍失败抛异常，由 LoadingScene 显示重试按钮。
 */
export async function loadLevelBank(): Promise<LevelBank> {
  const attempt = async (): Promise<LevelBank | null> => {
    const [intro, easy, medium, hard, daily] = await Promise.all([
      readJson<BucketFile>(FILES[0].path),
      readJson<BucketFile>(FILES[1].path),
      readJson<BucketFile>(FILES[2].path),
      readJson<BucketFile>(FILES[3].path),
      readJson<BucketFile>('assets/levels/daily.json'),
    ]);

    if (!intro || !easy || !medium || !hard || !daily?.pools) return null;

    return {
      intro: intro.levels,
      easy: easy.levels,
      medium: medium.levels,
      hard: hard.levels,
      daily: {
        easy: daily.pools.easy ?? [],
        medium: daily.pools.medium ?? [],
        hard: daily.pools.hard ?? [],
      },
      version: String(intro.version ?? 1),
    };
  };

  let bank = await attempt();
  if (!bank) {
    log.warn('题库加载失败，重试一次');
    bank = await attempt();
  }
  if (!bank) throw new Error('题库加载失败');

  log.info(
    `题库加载完成：intro=${bank.intro.length} easy=${bank.easy.length} medium=${bank.medium.length} hard=${bank.hard.length} daily=${bank.daily.easy.length + bank.daily.medium.length + bank.daily.hard.length}`
  );
  return bank;
}

/** 按难度取主线题库 */
export function levelsOf(bank: LevelBank, d: Difficulty): Level[] {
  switch (d) {
    case 'ENTRY':
      return bank.intro;
    case 'EASY':
      return bank.easy;
    case 'MEDIUM':
      return bank.medium;
    case 'HARD':
      return bank.hard;
  }
}

/** 同题挑战 ID 格式（§10.2）：{DIFF}_{三位数字} */
export const CHALLENGE_ID_RE = /^(INTRO|EASY|MEDIUM|HARD|DE|DM|DH)_\d{3}$/;

/** 把挑战题 ID 的前缀映射为主线难度；每日池按同难度降级到主线。 */
export function difficultyFromLevelId(levelId: string): Difficulty | null {
  const prefix = levelId.split('_')[0];
  switch (prefix) {
    case 'INTRO':
      return 'ENTRY';
    case 'EASY':
    case 'DE':
      return 'EASY';
    case 'MEDIUM':
    case 'DM':
      return 'MEDIUM';
    case 'HARD':
    case 'DH':
      return 'HARD';
    default:
      return null;
  }
}

export type ChallengeResolution =
  | { kind: 'accept'; level: Level; opponentSeconds: number }
  | { kind: 'fallback'; difficulty: Difficulty }
  | { kind: 'ignore' };

/**
 * 解析同题挑战启动参数（§10.2）。
 * - 格式非法 / 用时非法：忽略，正常进大厅
 * - 题库版本不一致 / 题目不存在：降级为同难度普通模式
 * - 否则：进入挑战模式
 */
export function resolveChallenge(
  bank: LevelBank,
  ch: string,
  t?: string,
  bv?: string
): ChallengeResolution {
  if (!CHALLENGE_ID_RE.test(ch)) return { kind: 'ignore' };
  const difficulty = difficultyFromLevelId(ch);
  if (!difficulty) return { kind: 'ignore' };

  const seconds = t && /^[1-9]\d*$/.test(t) ? Number(t) : 0;
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return { kind: 'ignore' };

  if (!bv || bv !== bank.version) return { kind: 'fallback', difficulty };
  const level = findLevel(bank, ch);
  if (!level) return { kind: 'fallback', difficulty };
  return { kind: 'accept', level, opponentSeconds: seconds };
}

/** 按 levelId 查找题目；找不到返回 null（同题挑战版本不匹配时用） */
export function findLevel(bank: LevelBank, levelId: string): Level | null {
  const prefix = levelId.split('_')[0];
  let pool: Level[];
  switch (prefix) {
    case 'INTRO':
      pool = bank.intro;
      break;
    case 'EASY':
      pool = bank.easy;
      break;
    case 'MEDIUM':
      pool = bank.medium;
      break;
    case 'HARD':
      pool = bank.hard;
      break;
    case 'DE':
      pool = bank.daily.easy;
      break;
    case 'DM':
      pool = bank.daily.medium;
      break;
    case 'DH':
      pool = bank.daily.hard;
      break;
    default:
      return null;
  }
  return pool.find((l) => l.id === levelId) ?? null;
}

/** 题目字符串 → 数字数组 */
export function toCells(s: string): number[] {
  const out = new Array<number>(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) - 48;
  return out;
}
