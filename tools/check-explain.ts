/**
 * 文案质量自检 —— 对齐《开发规格书 V1.1》§7.3
 *
 * 检查项：
 *  1. 每级（含 L5 三个子类）模板数 ≥ 3
 *  2. 模板占位符全部在合法白名单内
 *  3. 实跑提示链：文案无残留占位符、无连续重复
 *  4. 中文量词/搭配检查（自动规则 + 人工可读输出）
 *  5. 抽样打印各技巧实际文案
 *
 * 运行：npx tsx tools/check-explain.ts
 */

import * as fs from 'node:fs';
import { allTemplates, makeExplainer, PLACEHOLDER_WHITELIST } from '../src/core/solver/explain';
import { humanSolve } from '../src/core/solver/humanSolver';
import { setExplainer } from '../src/core/solver/techniques';

let failed = 0;
function fail(msg: string) {
  console.log(`  ✗ ${msg}`);
  failed++;
}

/**
 * 中文搭配禁忌规则。
 * 这些是脚本能自动发现的硬错误，比人工通读可靠。
 */
const BAD_PATTERNS: Array<{ re: RegExp; why: string }> = [
  { re: /条行|条列|条宫/, why: '量词错误：「行/列/宫」不能搭配「条」' },
  { re: /这个行|这个列|这个宫/, why: '指示词错误：应为「这一行」「这一列」「这一宫」' },
  // 「放在这一行上」是正确的中文（方位短语），但「这一行上剩下」读起来累赘
  { re: /(这一[行列宫])上(的|剩下|其余)/, why: '方位词冗余：「这一行上剩下的」应为「这一行剩下的」' },
  { re: /(这一[行列宫])(上|中)(只能放在|只可能落在)/, why: '方位词冗余：直接说「这一行」即可' },
  { re: /\{[a-zA-Z]+\}/, why: '存在未替换的占位符' },
  { re: /。。|，，|、、|。。/, why: '重复标点' },
  { re: /^\s|\s{2,}/, why: '多余空白' },
  { re: /单元|候选数位掩码|位掩码|候选集/, why: '出现技术术语，玩家看不懂' },
];

function checkPatterns(text: string, where: string) {
  for (const { re, why } of BAD_PATTERNS) {
    if (re.test(text)) fail(`${where}：${why} → 「${text}」`);
  }
}

// ---------------------------------------------------------------------------
// 1. 模板库检查
// ---------------------------------------------------------------------------
console.log('模板库检查');
console.log('='.repeat(70));
const pools = allTemplates();
for (const [name, list] of Object.entries(pools)) {
  const ok = list.length >= 3;
  console.log(`  ${name.padEnd(14)} ${list.length} 套  ${ok ? 'OK' : 'FAIL(<3)'}`);
  if (!ok) fail(`${name} 只有 ${list.length} 套模板，要求 ≥3`);

  for (const tpl of list) {
    const ph = tpl.match(/\{([a-zA-Z]+)\}/g) ?? [];
    for (const p of ph) {
      const key = p.slice(1, -1);
      if (!PLACEHOLDER_WHITELIST.has(key)) fail(`${name} 含未定义占位符 ${p}：${tpl}`);
    }
    if (!/[。！？]$/.test(tpl)) fail(`${name} 模板未以标点结尾：${tpl}`);
  }
}

// ---------------------------------------------------------------------------
// 2. 实跑检查
// ---------------------------------------------------------------------------
console.log('\n实跑检查（全部 1,000 道主题库题目）');
console.log('='.repeat(70));

const files = ['intro', 'easy', 'medium', 'hard'];
let totalSteps = 0;
let consecutiveDup = 0;
const samples = new Map<string, string[]>();

for (const name of files) {
  const data = JSON.parse(fs.readFileSync(`assets/levels/${name}.json`, 'utf-8'));
  for (const lv of data.levels) {
    // 每道题用全新 explainer，模拟「新开一局」
    setExplainer(makeExplainer({ avoidLast: true, rng: mulberry32(hash(lv.id)) }));
    const cells = Array.from(lv.puzzle as string).map((c) => c.charCodeAt(0) - 48);
    const r = humanSolve(cells);
    if (!r) continue;

    let prev: string | null = null;
    for (const s of r.steps) {
      totalSteps++;
      checkPatterns(s.explanation, `L${s.level}/${lv.id}`);
      if (s.explanation === prev) {
        consecutiveDup++;
        if (consecutiveDup <= 3) fail(`连续重复：${s.explanation}`);
      }
      prev = s.explanation;

      const key = `L${s.level} ${s.technique}${s.context?.subType ? `/${s.context.subType}` : ''}`;
      const arr = samples.get(key) ?? [];
      if (arr.length < 4 && !arr.includes(s.explanation)) arr.push(s.explanation);
      samples.set(key, arr);
    }
  }
}

console.log(`  总提示步数    ${totalSteps}`);
console.log(`  连续重复      ${consecutiveDup}  ${consecutiveDup === 0 ? 'OK' : 'FAIL'}`);

// ---------------------------------------------------------------------------
// 3. 抽样展示
// ---------------------------------------------------------------------------
console.log('\n各技巧实际文案样本');
console.log('='.repeat(70));
for (const [key, arr] of Array.from(samples.entries()).sort()) {
  console.log(`\n[${key}]`);
  for (const t of arr) console.log(`  · ${t}`);
}

// ---------------------------------------------------------------------------
// 4. 连续提示链（读起来是否自然）
// ---------------------------------------------------------------------------
console.log('\n连续提示链（HARD_001 前 8 步）');
console.log('='.repeat(70));
const hard = JSON.parse(fs.readFileSync('assets/levels/hard.json', 'utf-8'));
const lv0 = hard.levels[0];
setExplainer(makeExplainer({ avoidLast: true, rng: mulberry32(20261206) }));
const cells0 = Array.from(lv0.puzzle as string).map((c) => c.charCodeAt(0) - 48);
const r0 = humanSolve(cells0)!;
for (const s of r0.steps.slice(0, 8)) {
  const where = s.targetCell ? `R${s.targetCell.r + 1}C${s.targetCell.c + 1}` : `${s.eliminatedCells.length} 处候选`;
  console.log(`  L${s.level} ${where.padEnd(8)} ${s.explanation}`);
}

console.log('\n' + '='.repeat(70));
if (failed) {
  console.log(`结论：${failed} 项未通过`);
  process.exit(1);
}
console.log('结论：文案库全部检查通过。');

// ---------------------------------------------------------------------------
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
