/**
 * 求解器回归比对工具
 *
 * 用途：验证 TypeScript 移植版与 Python 参考实现的 maxLevel 判定完全一致。
 * 运行：npx tsx tools/regress.ts [题库目录]
 *
 * 输出：逐档通过率 + 不一致题目清单（含 id、声明值、TS 实际值）
 * 退出码：全一致返回 0，否则返回 1（可直接接入 CI）
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { humanSolve } from '../src/core/solver/humanSolver';

interface Level {
  id: string;
  size: number;
  maxLevel: number;
  puzzle: string;
  solution: string;
}

interface BucketFile {
  version: number;
  difficulty?: number;
  levels: Level[];
  pools?: Record<string, Level[]>;
}

function toCells(s: string): number[] {
  const out: number[] = new Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) - 48;
  return out;
}

interface Mismatch {
  id: string;
  file: string;
  declared: number;
  actual: number | 'STUCK';
  steps?: number;
}

function checkFile(filePath: string): { total: number; ok: number; bad: Mismatch[] } {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const data = JSON.parse(raw) as BucketFile;
  const fileName = path.basename(filePath);

  const items: Level[] = [];
  if (data.pools) {
    for (const pool of Object.values(data.pools)) items.push(...pool);
  } else if (data.levels) {
    items.push(...data.levels);
  }

  const bad: Mismatch[] = [];
  let ok = 0;

  for (const lv of items) {
    const cells = toCells(lv.puzzle);
    const got = humanSolve(cells);
    if (!got) {
      bad.push({ id: lv.id, file: fileName, declared: lv.maxLevel, actual: 'STUCK' });
      continue;
    }
    if (got.maxLevel !== lv.maxLevel) {
      bad.push({
        id: lv.id,
        file: fileName,
        declared: lv.maxLevel,
        actual: got.maxLevel,
        steps: got.steps.length,
      });
      continue;
    }
    ok++;
  }
  return { total: items.length, ok, bad };
}

function main() {
  const dir = process.argv[2] || path.resolve(__dirname, '../assets/levels');
  const files = ['intro', 'easy', 'medium', 'hard', 'daily']
    .map((n) => path.join(dir, `${n}.json`))
    .filter((p) => fs.existsSync(p));

  if (files.length === 0) {
    console.error(`未找到题库文件，目录: ${dir}`);
    process.exit(1);
  }

  console.log('求解器回归比对（TypeScript vs Python 生成结果）');
  console.log('='.repeat(64));

  let totalAll = 0;
  let okAll = 0;
  const allBad: Mismatch[] = [];
  const t0 = Date.now();

  for (const f of files) {
    const t = Date.now();
    const { total, ok, bad } = checkFile(f);
    totalAll += total;
    okAll += ok;
    allBad.push(...bad);
    const status = bad.length === 0 ? 'PASS' : `FAIL(${bad.length})`;
    console.log(
      `${path.basename(f).padEnd(14)} ${String(ok).padStart(4)}/${String(total).padEnd(4)} ${status.padEnd(10)} ${Date.now() - t}ms`
    );
  }

  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log('='.repeat(64));
  console.log(`合计 ${okAll}/${totalAll} 一致   耗时 ${elapsed}s`);

  if (allBad.length) {
    console.log(`\n不一致明细（最多显示 30 条）：`);
    for (const m of allBad.slice(0, 30)) {
      console.log(
        `  ${m.id.padEnd(14)} @${m.file.padEnd(12)} 声明 ${m.declared}  实际 ${m.actual}${m.steps ? ` (${m.steps} 步)` : ''}`
      );
    }
    if (allBad.length > 30) console.log(`  ... 另有 ${allBad.length - 30} 条`);
    process.exit(1);
  }
  console.log('\n结论：TypeScript 技巧链与 Python 参考实现完全一致。');
}

main();
