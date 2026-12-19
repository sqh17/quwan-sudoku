/**
 * 每日挑战映射回归 —— 对齐规格书 §6.1
 *
 * 这个脚本存在的原因：每日映射有过两次 P0 级时区/星期错误，
 * 且错误在真机上只表现为「难度不对」，很难第一时间发现。
 * 必须用脚本把 364 天的完整映射锁死。
 *
 * 校验项：
 *  1. 2026-01-05（周一）起连续 7 天，难度必须是 易易中中中难难
 *  2. 364 天内每道每日题恰好被使用一次（无重复、无遗漏）
 *  3. 每个池的题量与 POOL_SIZE 一致
 *  4. 跨年（2026-12-31 → 2027-01-01）难度不漂移
 *
 * 用法：npx tsx tools/check-daily.ts
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

// ---- 从 src 直接引入被测实现（不重复实现，避免测的和跑的不是一份代码） ----
// DailyMapper 依赖 managers/LevelBank 的类型与 utils/time，
// 这些在 Node 下无副作用，可直接 import。
import { getDailyLevel, canRecordDaily, currentStreak, recordDailyCompletion } from '../src/core/DailyMapper';
import type { LevelBank } from '../src/managers/LevelBank';
import type { DailyRecords } from '../src/managers/Storage';

let failures = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

function loadBank(): LevelBank {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/levels', f), 'utf8'));
  const intro = read('intro.json');
  const easy = read('easy.json');
  const medium = read('medium.json');
  const hard = read('hard.json');
  const daily = read('daily.json');
  return {
    intro: intro.levels,
    easy: easy.levels,
    medium: medium.levels,
    hard: hard.levels,
    daily: {
      easy: daily.pools.easy,
      medium: daily.pools.medium,
      hard: daily.pools.hard,
    },
    version: String(intro.version),
  };
}

/** YYYY-MM-DD + n 天 */
function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const ts = Date.UTC(y, m - 1, d) + n * 86400000;
  const dt = new Date(ts);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function main(): void {
  const bank = loadBank();

  console.log('\n[1] 题池规模');
  check('daily.easy = 104', bank.daily.easy.length === 104, `实际 ${bank.daily.easy.length}`);
  check('daily.medium = 156', bank.daily.medium.length === 156, `实际 ${bank.daily.medium.length}`);
  check('daily.hard = 104', bank.daily.hard.length === 104, `实际 ${bank.daily.hard.length}`);

  console.log('\n[2] 周一至周日难度递增（2026-01-05 是周一）');
  const expect = ['EASY', 'EASY', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'HARD', 'HARD'];
  const labels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  for (let i = 0; i < 7; i++) {
    const date = addDays('2026-01-05', i);
    const sel = getDailyLevel(bank, date);
    check(`${date} ${labels[i]} → ${expect[i]}`, sel?.difficulty === expect[i], `实际 ${sel?.difficulty}`);
  }

  console.log('\n[3] 364 天内每题恰好使用一次');
  const usage = new Map<string, number>();
  for (let i = 0; i < 364; i++) {
    const date = addDays('2026-01-01', i);
    const sel = getDailyLevel(bank, date);
    if (!sel) {
      failures++;
      console.error(`  ✗ ${date} 取题失败`);
      continue;
    }
    usage.set(sel.level.id, (usage.get(sel.level.id) ?? 0) + 1);
  }
  const total = bank.daily.easy.length + bank.daily.medium.length + bank.daily.hard.length;
  const repeated = [...usage.entries()].filter(([, n]) => n > 1);
  const missing = [
    ...bank.daily.easy.map((l) => l.id),
    ...bank.daily.medium.map((l) => l.id),
    ...bank.daily.hard.map((l) => l.id),
  ].filter((id) => !usage.has(id));

  check(`使用题数 = ${total}`, usage.size === total, `实际 ${usage.size}`);
  check('无重复使用', repeated.length === 0, `重复 ${repeated.length} 题: ${repeated.slice(0, 5).map(([k]) => k).join(',')}`);
  check('无遗漏', missing.length === 0, `遗漏 ${missing.length} 题: ${missing.slice(0, 5).join(',')}`);

  console.log('\n[4] 跨年难度不漂移');
  const crossYear: Array<[string, string]> = [
    ['2026-12-28', 'EASY'],
    ['2026-12-29', 'EASY'],
    ['2026-12-30', 'MEDIUM'],
    ['2026-12-31', 'MEDIUM'],
    ['2027-01-01', 'MEDIUM'],
    ['2027-01-02', 'HARD'],
    ['2027-01-03', 'HARD'],
  ];
  for (const [date, diff] of crossYear) {
    const sel = getDailyLevel(bank, date);
    check(`${date} → ${diff}`, sel?.difficulty === diff, `实际 ${sel?.difficulty}`);
  }

  console.log('\n[5] 防改时间校验（§6.3）');
  const rec: DailyRecords = {
    completedDates: ['2026-12-05'],
    maxCompletedDateStr: '2026-12-05',
    dailyTimes: {},
  };
  check('往后一天允许', canRecordDaily('2026-12-06', rec) === true);
  check('往前一天拒绝', canRecordDaily('2026-12-04', rec) === false);
  check('同日允许（重玩）', canRecordDaily('2026-12-05', rec) === true);

  console.log('\n[6] 连续天数');
  const streakRec: DailyRecords = {
    completedDates: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'],
    maxCompletedDateStr: '2026-12-05',
    dailyTimes: {},
  };
  check('今天已完成的连续 5 天', currentStreak(streakRec, '2026-12-05') === 5, `实际 ${currentStreak(streakRec, '2026-12-05')}`);
  check('今天未完成仍算 5 天', currentStreak(streakRec, '2026-12-06') === 5, `实际 ${currentStreak(streakRec, '2026-12-06')}`);
  check('断签后为 0', currentStreak(streakRec, '2026-12-10') === 0, `实际 ${currentStreak(streakRec, '2026-12-10')}`);

  console.log('\n[7] 每日用时记录（「查看成绩」回看依赖它）');
  {
    const empty: DailyRecords = { completedDates: [], maxCompletedDateStr: '', dailyTimes: {} };
    const first = recordDailyCompletion('2026-12-14', empty, 183);
    check('首次完成记录用时', first.records.dailyTimes['2026-12-14'] === 183, `实际 ${first.records.dailyTimes['2026-12-14']}`);

    // 同日重玩：更快则刷新，更慢则保留原纪录
    const faster = recordDailyCompletion('2026-12-14', first.records, 120);
    check('重玩更快会刷新用时', faster.records.dailyTimes['2026-12-14'] === 120, `实际 ${faster.records.dailyTimes['2026-12-14']}`);
    check('重玩不算新完成', faster.isNew === false);
    const slower = recordDailyCompletion('2026-12-14', faster.records, 300);
    check('重玩更慢保留最快纪录', slower.records.dailyTimes['2026-12-14'] === 120, `实际 ${slower.records.dailyTimes['2026-12-14']}`);

    // 往后一天：新完成 + 独立用时
    const nextDay = recordDailyCompletion('2026-12-15', slower.records, 90);
    check('次日独立记录用时', nextDay.records.dailyTimes['2026-12-15'] === 90);
    check('前一日用时不受影响', nextDay.records.dailyTimes['2026-12-14'] === 120);

    // 旧档没有 dailyTimes 字段时不能崩
    const legacy = { completedDates: ['2026-12-10'], maxCompletedDateStr: '2026-12-10' } as DailyRecords;
    const fromLegacy = recordDailyCompletion('2026-12-14', legacy, 60);
    check('旧档无 dailyTimes 时可正常写入', fromLegacy.records.dailyTimes['2026-12-14'] === 60);
  }

  console.log('');
  if (failures > 0) {
    console.error(`❌ 每日映射校验失败：${failures} 项\n`);
    process.exit(1);
  }
  console.log('✅ 每日映射校验全部通过\n');
}

main();
