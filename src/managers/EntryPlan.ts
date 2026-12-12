/**
 * 入门教学线与自由练习池。
 *
 * 教学线固定为：
 *   4×4 20 道 → 6×6 40 道 → 自由练习
 *
 * 题库顺序不是玩法依赖，教学线在这里显式按尺寸和题号挑选。
 */

import type { Level, LevelBank } from './LevelBank';
import type { UserProfile } from './Storage';
import { isCleared } from './Storage';

export const ENTRY_TUTORIAL_4X4_COUNT = 20;
export const ENTRY_TUTORIAL_6X6_COUNT = 40;
export const ENTRY_TUTORIAL_TOTAL =
  ENTRY_TUTORIAL_4X4_COUNT + ENTRY_TUTORIAL_6X6_COUNT;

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
}

function levelIndex(level: Level): number {
  const match = /_(\d+)$/.exec(level.id);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function byLevelIndex(a: Level, b: Level): number {
  return levelIndex(a) - levelIndex(b);
}

function sizeLevels(bank: LevelBank, size: 4 | 6): Level[] {
  return bank.intro.filter((level) => level.size === size).sort(byLevelIndex);
}

export function buildEntryPlan(bank: LevelBank): EntryPlan {
  const levels4 = sizeLevels(bank, 4);
  const levels6 = sizeLevels(bank, 6);
  const tutorial4 = levels4.slice(0, ENTRY_TUTORIAL_4X4_COUNT);
  const tutorial6 = levels6.slice(0, ENTRY_TUTORIAL_6X6_COUNT);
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
