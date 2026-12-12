/**
 * 入门教学线回归测试：
 *   4×4 六关 → 6×6 六关 → 自由练习池，共 12 关
 *
 * 重点校验「难度曲线」而非固定题号：教学关必须按空位数由少到多排列，
 * 否则压缩关数只是变短，不是变合理。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildEntryPlan,
  emptyCount,
  ENTRY_TUTORIAL_4X4_COUNT,
  ENTRY_TUTORIAL_6X6_COUNT,
  ENTRY_TUTORIAL_TOTAL,
  getEntryProgress,
  pickEntryLevel,
} from '../src/managers/EntryPlan';
import { defaultProfile, isCleared, markCleared, type UserProfile } from '../src/managers/Storage';
import type { Level, LevelBank } from '../src/managers/LevelBank';
import {
  getCompletedFixtureLevel,
  makeCompletedSnapshot,
  parseDevEntryStage,
  prepareEntryStage,
} from '../src/dev/DevFixtures';

const ROOT = path.resolve(import.meta.dirname, '..');
let failures = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

function readLevels(name: string): Level[] {
  const raw = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'assets/levels', `${name}.json`), 'utf8')
  ) as { levels: Level[] };
  return raw.levels;
}

const bank: LevelBank = {
  intro: readLevels('intro'),
  easy: [],
  medium: [],
  hard: [],
  daily: { easy: [], medium: [], hard: [] },
  version: '1',
};

function clearLevels(profile: UserProfile, levels: Level[]): void {
  for (const level of levels) {
    markCleared(profile, level.id, 'ENTRY', bank.intro.length);
  }
}

console.log('\n[1] 教学计划结构');
const plan = buildEntryPlan(bank);
check(`4×4 教学 ${ENTRY_TUTORIAL_4X4_COUNT} 道`, plan.tutorial4.length === ENTRY_TUTORIAL_4X4_COUNT);
check(`6×6 教学 ${ENTRY_TUTORIAL_6X6_COUNT} 道`, plan.tutorial6.length === ENTRY_TUTORIAL_6X6_COUNT);
check('4×4 教学尺寸正确', plan.tutorial4.every((level) => level.size === 4));
check('6×6 教学尺寸正确', plan.tutorial6.every((level) => level.size === 6));
// 教学线现在跨档：开头必须是 L1（只需唯一数法），结尾要有进阶技巧，
// 否则「12 关」只是把 60 关砍短，曲线依旧平的。
check('4×4 首关为 L1', plan.tutorial4[0]?.maxLevel === 1, `实际 L${plan.tutorial4[0]?.maxLevel}`);
check('6×6 首关为 L1', plan.tutorial6[0]?.maxLevel === 1, `实际 L${plan.tutorial6[0]?.maxLevel}`);
check(
  '4×4 末关超出 L1',
  (plan.tutorial4[plan.tutorial4.length - 1]?.maxLevel ?? 0) > 1,
  `实际 L${plan.tutorial4[plan.tutorial4.length - 1]?.maxLevel}`
);
check(
  '6×6 末关超出 L1',
  (plan.tutorial6[plan.tutorial6.length - 1]?.maxLevel ?? 0) > 1,
  `实际 L${plan.tutorial6[plan.tutorial6.length - 1]?.maxLevel}`
);
check('4×4 教学链深度单调不减', plan.tutorial4.every((l, i) => i === 0 || l.maxLevel >= plan.tutorial4[i - 1].maxLevel));
check('6×6 教学链深度单调不减', plan.tutorial6.every((l, i) => i === 0 || l.maxLevel >= plan.tutorial6[i - 1].maxLevel));

check(
  `练习池为剩余 ${bank.intro.length - ENTRY_TUTORIAL_TOTAL} 道`,
  plan.practice.length === bank.intro.length - ENTRY_TUTORIAL_TOTAL,
  `实际 ${plan.practice.length}`
);

const tutorialIds = new Set(plan.tutorial.map((level) => level.id));
check('练习池不包含教学题', plan.practice.every((level) => !tutorialIds.has(level.id)));
check('全量题目无遗漏', new Set([...plan.tutorial, ...plan.practice].map((level) => level.id)).size === bank.intro.length);

console.log('\n[1.1] 难度曲线（按空位数递增）');
function monotonic(levels: Level[]): boolean {
  return levels.every((level, i) => i === 0 || emptyCount(level) >= emptyCount(levels[i - 1]));
}
check('4×4 教学空位数单调不减', monotonic(plan.tutorial4), plan.tutorial4.map(emptyCount).join(','));
check('6×6 教学空位数单调不减', monotonic(plan.tutorial6), plan.tutorial6.map(emptyCount).join(','));
check('整条教学线空位数单调不减', monotonic(plan.tutorial), plan.tutorial.map(emptyCount).join(','));
check(
  '最后一关比第一关难',
  emptyCount(plan.tutorial[plan.tutorial.length - 1]) > emptyCount(plan.tutorial[0]),
  `${emptyCount(plan.tutorial[0])} → ${emptyCount(plan.tutorial[plan.tutorial.length - 1])}`
);
// 曲线必须「真的」递进，不能 6 关全取同一空位数（这是 v1.1 的坑：
// 题库里 4×4 有 20 道 6 空位，按空位数取最简 6 道会得到 6,6,6,6,6,6）
check(
  '4×4 教学覆盖至少 2 种空位数',
  new Set(plan.tutorial4.map(emptyCount)).size >= 2,
  plan.tutorial4.map(emptyCount).join(',')
);
check(
  '6×6 教学覆盖至少 3 种空位数',
  new Set(plan.tutorial6.map(emptyCount)).size >= 3,
  plan.tutorial6.map(emptyCount).join(',')
);
// 第一关必须是最简单的档位（保证新用户第一局能立刻做出来）
const easiest4Empty = Math.min(...plan.practice.concat(plan.tutorial4).filter((l) => l.size === 4).map(emptyCount));
const easiest6Empty = Math.min(...plan.practice.concat(plan.tutorial6).filter((l) => l.size === 6).map(emptyCount));
check('4×4 第一关取自最简档', emptyCount(plan.tutorial4[0]) === easiest4Empty, `实际 ${emptyCount(plan.tutorial4[0])} / 最简 ${easiest4Empty}`);
check('6×6 第一关取自最简档', emptyCount(plan.tutorial6[0]) === easiest6Empty, `实际 ${emptyCount(plan.tutorial6[0])} / 最简 ${easiest6Empty}`);
// 教学关不能把同尺寸最难的题塞进来
const hardest4 = Math.max(...plan.practice.filter((l) => l.size === 4).map(emptyCount));
check(
  '4×4 教学不包含最难题',
  emptyCount(plan.tutorial4[plan.tutorial4.length - 1]) < hardest4,
  `教学最难 ${emptyCount(plan.tutorial4[plan.tutorial4.length - 1])} / 练习最难 ${hardest4}`
);

console.log('\n[2] 新用户从 4×4 开始');
const profile = defaultProfile();
const first = pickEntryLevel(bank, profile, () => 0);
check('第一题存在', first !== null);
check('第一题是 4×4', first?.size === 4, `实际 ${first?.size}`);
check('第一题属于教学线', first ? tutorialIds.has(first.id) : false);

console.log('\n[3] 4×4 完成后进入 6×6');
const beforeAny = getEntryProgress(bank, defaultProfile());
check('新用户简单档未解锁', !beforeAny.easyUnlocked);
clearLevels(profile, plan.tutorial4);
const after4 = getEntryProgress(bank, profile);
check('4×4 教学已全部完成', after4.stage === '6x6', `实际 ${after4.stage}`);
check('下一题是 6×6', after4.nextTutorial?.size === 6, `实际 ${after4.nextTutorial?.size}`);
check('4×4 完成后简单档解锁', after4.easyUnlocked);
check('教学线尚未完成', !after4.tutorialDone);
check(
  `教学进度 ${ENTRY_TUTORIAL_4X4_COUNT}/${ENTRY_TUTORIAL_TOTAL}`,
  after4.tutorialCleared === ENTRY_TUTORIAL_4X4_COUNT,
  `实际 ${after4.tutorialCleared}`
);

console.log('\n[4] 教学完成后进入练习池');
clearLevels(profile, plan.tutorial6);
const afterTutorial = getEntryProgress(bank, profile);
check('教学线完成', afterTutorial.tutorialDone);
check(
  `教学进度 ${ENTRY_TUTORIAL_TOTAL}/${ENTRY_TUTORIAL_TOTAL}`,
  afterTutorial.tutorialCleared === ENTRY_TUTORIAL_TOTAL,
  `实际 ${afterTutorial.tutorialCleared}`
);
check('教学完成后简单档仍解锁', afterTutorial.easyUnlocked);
check('下一题进入练习阶段', afterTutorial.stage === 'practice', `实际 ${afterTutorial.stage}`);

const practice = pickEntryLevel(bank, profile, () => 0);
check('练习题目存在', practice !== null);
check('练习题目不来自教学线', practice ? !tutorialIds.has(practice.id) : false);
check(
  '练习题目在练习池内',
  practice ? plan.practice.some((level) => level.id === practice.id) : false
);

console.log('\n[5] 开发版快进夹具');
check('解析 4x4 阶段', parseDevEntryStage('4x4') === '4x4');
check('解析 6x6 阶段', parseDevEntryStage('6x6') === '6x6');
check('解析 practice 阶段', parseDevEntryStage('practice') === 'practice');
check('拒绝非法阶段', parseDevEntryStage('hell') === null);

const stage6Profile = prepareEntryStage(bank, defaultProfile(), '6x6');
check(
  '快进 6x6 后 4×4 教学已完成',
  buildEntryPlan(bank).tutorial4.every((level) => isCleared(stage6Profile, level.id, 'ENTRY'))
);
check('快进 6x6 后阶段为 6x6', getEntryProgress(bank, stage6Profile).stage === '6x6');

const practiceProfile = prepareEntryStage(bank, defaultProfile(), 'practice');
check('快进练习后教学完成', getEntryProgress(bank, practiceProfile).tutorialDone);
check('快进练习后阶段为 practice', getEntryProgress(bank, practiceProfile).stage === 'practice');

const fixtureLevel = getCompletedFixtureLevel(bank, '6x6');
check('完成存档取自 6×6 教学', fixtureLevel?.size === 6);
const fixture = fixtureLevel ? makeCompletedSnapshot(fixtureLevel) : null;
check('完成存档盘面等于 solution', fixture ? fixture.currentGrid.join('') === fixtureLevel?.solution : false);
check('完成存档 notes 长度正确', fixture ? fixture.notesGrid.length === 36 : false);

console.log('');
if (failures > 0) {
  console.error(`❌ 入门教学线校验失败：${failures} 项\n`);
  process.exit(1);
}
console.log('✅ 入门教学线校验通过\n');
