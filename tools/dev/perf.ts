import * as fs from 'node:fs';
import { humanSolve, createState } from '../../src/core/solver/humanSolver';
import { solveStep } from '../../src/core/solver/humanSolver';

const data = JSON.parse(fs.readFileSync('assets/levels/hard.json', 'utf-8'));
const lv = data.levels[0];
const cells = Array.from(lv.puzzle as string).map(c => c.charCodeAt(0) - 48);

// 1) 完整解一道 HARD 题
const N = 200;
let t0 = performance.now();
for (let i = 0; i < N; i++) humanSolve(cells);
const fullMs = (performance.now() - t0) / N;
console.log(`完整解 HARD 题: ${fullMs.toFixed(2)} ms/次  (要求 < 300ms)`);

// 2) 单次 solveStep
const st = createState(cells);
const M = 2000;
t0 = performance.now();
for (let i = 0; i < M; i++) solveStep(st);
const stepMs = (performance.now() - t0) / M;
console.log(`单次 solveStep: ${stepMs.toFixed(4)} ms/次  (要求 < 5ms)`);

// 3) 提示链展示（前 6 步）
const r = humanSolve(cells)!;
console.log(`\n${lv.id}  共 ${r.steps.length} 步  maxLevel=${r.maxLevel}`);
for (const s of r.steps.slice(0, 6)) {
  const tgt = s.targetCell ? `→ R${s.targetCell.r + 1}C${s.targetCell.c + 1}=${s.targetValue}` : `→ 排除 ${s.eliminatedCells.length} 处候选`;
  console.log(`  L${s.level} ${s.technique.padEnd(20)} ${tgt}`);
  console.log(`     ${s.explanation}`);
}
