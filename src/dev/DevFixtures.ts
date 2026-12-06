/**
 * 开发版测试夹具。
 *
 * 这里只准备数据，不判断环境。调用方必须用 IS_DEV 包裹，保证生产包不会执行。
 */

import type { Level, LevelBank } from '../managers/LevelBank';
import type { SavedBoardSnapshot, UserProfile } from '../managers/Storage';
import { markCleared } from '../managers/Storage';
import { buildEntryPlan } from '../managers/EntryPlan';

export type DevEntryStage = '4x4' | '6x6' | 'practice';

export function parseDevEntryStage(value: string | undefined): DevEntryStage | null {
  if (value === '4x4' || value === '6x6' || value === 'practice') return value;
  return null;
}

export function prepareEntryStage(
  bank: LevelBank,
  profile: UserProfile,
  stage: DevEntryStage
): UserProfile {
  const next: UserProfile = {
    ...profile,
    clearedBits: { ...profile.clearedBits, ENTRY: '' },
  };

  if (stage === '4x4') return next;

  const plan = buildEntryPlan(bank);
  const levels = stage === '6x6' ? plan.tutorial4 : plan.tutorial;
  for (const level of levels) {
    markCleared(next, level.id, 'ENTRY', bank.intro.length);
  }
  return next;
}

export function getCompletedFixtureLevel(
  bank: LevelBank,
  stage: DevEntryStage
): Level | null {
  const plan = buildEntryPlan(bank);
  if (stage === '4x4') return plan.tutorial4[0] ?? null;
  if (stage === '6x6') return plan.tutorial6[0] ?? null;
  return plan.practice[0] ?? plan.tutorial6[0] ?? plan.tutorial4[0] ?? null;
}

export function makeCompletedSnapshot(level: Level): SavedBoardSnapshot {
  return {
    levelId: level.id,
    difficulty: 'ENTRY',
    size: level.size,
    currentGrid: level.solution.split('').map(Number),
    notesGrid: Array.from({ length: level.size * level.size }, () => []),
    elapsedSeconds: 203,
    heartsLeft: 0,
    freeHintUsed: false,
    savedAt: Date.now(),
  };
}
