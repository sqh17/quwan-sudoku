import * as fs from 'node:fs';
import { humanSolve } from '../../src/core/solver/humanSolver';

const data = JSON.parse(fs.readFileSync('assets/levels/hard.json', 'utf-8'));
const lv = data.levels[0];
const cells = Array.from(lv.puzzle as string).map(c => c.charCodeAt(0) - 48);
const r = humanSolve(cells)!;

// 统计技巧分布
const dist: Record<string, number> = {};
for (const s of r.steps) dist[`L${s.level} ${s.technique}`] = (dist[`L${s.level} ${s.technique}`] || 0) + 1;
console.log('技巧分布:', dist);
console.log('\nL5 步骤明细:');
for (const s of r.steps.filter(s => s.level === 5)) {
  console.log(`  evidence: ${s.evidenceCells.map(c => `R${c.r+1}C${c.c+1}`).join(' ')}`);
  console.log(`  eliminate: ${s.eliminatedCells.map(c => `R${c.r+1}C${c.c+1}≠${c.val}`).join(' ')}`);
  // 紧随其后的一步
  const i = r.steps.indexOf(s);
  const next = r.steps[i + 1];
  if (next) console.log(`  紧随其后: L${next.level} ${next.technique} ${next.targetCell ? `R${next.targetCell.r+1}C${next.targetCell.c+1}=${next.targetValue}` : '排除'}`);
  console.log();
}
