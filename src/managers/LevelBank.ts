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
