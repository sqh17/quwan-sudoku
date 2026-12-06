/**
 * 教学文案模板 —— 对齐《开发规格书 V1.1》§7.3
 *
 * 设计要点：
 *  1. 每级至少 3 套模板，随机选取
 *  2. 同一局游戏内「连续两次提示不重复同一模板」（见 makeExplainer 的 avoidLast）
 *  3. 文案全部为口语化中文，不出现「单元」「候选」「位掩码」等术语
 *  4. 占位符用 {name} 形式，由 formatTemplate 填充
 *
 * 占位符约定（中文量词是易错点，务必区分）：
 *  {unit}        「这一行」/「这一列」/「这一宫」——已含指示词与量词
 *  {unitKind}    「行」/「列」/「宫」——裸名词，用于「同{unitKind}」「整{unitKind}」
 *  {thisUnit}    「这条行」→ 不推荐；中文里「行」用「一行」，「列」用「一列」，「宫」用「一宫」
 *  {v}           目标数字
 *  {n}           盘面阶数（4/6/9）
 *  {excluded}    被排除数字列表，如「1、3、7」
 *  {a} / {b}     显性数对的两个数字
 */

import type { HintContext, UnitKind } from './types';

/** 裸单元名：「行」/「列」/「宫」 */
const UNIT_KIND_NAME: Record<UnitKind, string> = {
  row: '行',
  col: '列',
  box: '宫',
};

/** 带指示词的完整指代：「这一行」/「这一列」/「这一宫」 */
const UNIT_DEMONSTRATIVE: Record<UnitKind, string> = {
  row: '这一行',
  col: '这一列',
  box: '这一宫',
};

/** 「整行」/「整列」/「整宫」 */
const UNIT_WHOLE: Record<UnitKind, string> = {
  row: '整行',
  col: '整列',
  box: '整宫',
};

function num(n: number): string {
  return String(n);
}

// ---------------------------------------------------------------------------
// L1 最后余数
// ---------------------------------------------------------------------------
const L1_TEMPLATES: string[] = [
  '{unit}只剩一个空位，还缺 {v}，只能填这里。',
  '{whole}数下来，其他数字都齐了，就差 {v}，填在这一格。',
  '{unit}只空着一格，把缺的 {v} 放进去，{whole}就补齐了。',
  '数一数{unit}：1 到 {n} 里只有 {v} 还没出现，就是它。',
];

// ---------------------------------------------------------------------------
// L2 宫内排除
// ---------------------------------------------------------------------------
const L2_TEMPLATES: string[] = [
  '看这一宫：其他位置都被同行或同列的 {v} 挡住了，只剩这一格能放 {v}。',
  '这一宫里，{v} 只能放在这一格——别的位置都被同一行或同一列的 {v} 排掉了。',
  '这一宫的其他格子都不能放 {v} 了，所以 {v} 一定在这里。',
  '盯着这一宫找 {v}：横竖扫过去，只有这一格还没被挡住。',
];

// ---------------------------------------------------------------------------
// L3 行列排除
// ---------------------------------------------------------------------------
const L3_TEMPLATES: string[] = [
  '{unit}里，{v} 只有这一个位置可以放，其他格都被排除了。',
  '顺着{unit}看：{v} 能落的地方只剩这一格。',
  '{unit}的 {v} 有着落了——除了这里，别的位置都被同宫或同列的 {v} 堵死了。',
  '{whole}扫一遍 {v}，只有这一格还空着能放。',
];

// ---------------------------------------------------------------------------
// L4 唯余
//
// 注意：9×9 的唯余会把 8 个数字全部列出，读起来很啰嗦。
// 因此模板里用 {excludedShort}（最多列 3 个 + 「等」），只在需要时列全。
// ---------------------------------------------------------------------------
const L4_TEMPLATES: string[] = [
  '这一格同行、同列、同宫已经出现了 {excludedShort}，只剩 {v} 能填。',
  '把这一格能排除的都排掉：{excludedShort}都不行，最后只剩 {v}。',
  '这一格横竖看一圈，别的数字全被占了，唯一能填的就是 {v}。',
  '这一格只剩一个候选数——{v}，填它。',
];

// ---------------------------------------------------------------------------
// L5a 区块摒除（Pointing：宫 → 线）
// ---------------------------------------------------------------------------
const L5_POINTING_TEMPLATES: string[] = [
  '这一宫里 {v} 只能放在{unit}，所以{unit}在宫外的格子都不能放 {v}。',
  '注意这一宫：{v} 全挤在{unit}了，于是{unit}剩下的位置都排除 {v}。',
  '{v} 在这一宫内只可能落在{unit}，因此宫外的同{unitKind}格子里不能再有 {v}。',
];

// ---------------------------------------------------------------------------
// L5a 区块摒除（Claiming：线 → 宫）
// ---------------------------------------------------------------------------
const L5_CLAIMING_TEMPLATES: string[] = [
  '{unit}里的 {v} 全落在同一宫，所以这一宫的其他格子都不能放 {v}。',
  '{unit}的 {v} 只出现在一个宫里，那个宫剩下的位置就排除 {v}。',
  '既然 {v} 在{unit}中必须放在这一宫内，宫里的其他格子就排除 {v}。',
];

// ---------------------------------------------------------------------------
// L5b 显性数对
// ---------------------------------------------------------------------------
const L5_PAIR_TEMPLATES: string[] = [
  '这两格只能填 {a} 和 {b}，所以同一{unitKind}的其他格子都不能填 {a} 或 {b}。',
  '这两格的候选数一模一样，都是 {a} 和 {b}——它们占住了这两个数，同{unitKind}别处就不能再用。',
  '发现一对「{a}/{b}」：这两格非此即彼，于是同{unitKind}其他位置排除 {a} 和 {b}。',
];

// ---------------------------------------------------------------------------
// 模板选择
// ---------------------------------------------------------------------------
type TemplatePool = 'L1' | 'L2' | 'L3' | 'L4' | 'L5_POINTING' | 'L5_CLAIMING' | 'L5_PAIR';

const POOLS: Record<TemplatePool, string[]> = {
  L1: L1_TEMPLATES,
  L2: L2_TEMPLATES,
  L3: L3_TEMPLATES,
  L4: L4_TEMPLATES,
  L5_POINTING: L5_POINTING_TEMPLATES,
  L5_CLAIMING: L5_CLAIMING_TEMPLATES,
  L5_PAIR: L5_PAIR_TEMPLATES,
};

function poolOf(ctx: HintContext, level: number): TemplatePool {
  if (level === 1) return 'L1';
  if (level === 2) return 'L2';
  if (level === 3) return 'L3';
  if (level === 4) return 'L4';
  if (ctx.subType === 'pair') return 'L5_PAIR';
  if (ctx.subType === 'claiming') return 'L5_CLAIMING';
  return 'L5_POINTING';
}

/**
 * 文案生成器工厂。
 *
 * avoidLast=true 时，同一实例会记住上一套用过的模板，下一次换一套
 * （池内 ≥3 套，保证换得开）。UI 侧应在「同一局游戏」内复用同一个实例。
 */
export function makeExplainer(opts: { avoidLast?: boolean; rng?: () => number } = {}) {
  const avoidLast = opts.avoidLast ?? true;
  const rng = opts.rng ?? Math.random;
  const lastByPool = new Map<TemplatePool, number>();

  function pick(pool: TemplatePool): string {
    const list = POOLS[pool];
    let idx = Math.floor(rng() * list.length);
    if (idx >= list.length) idx = list.length - 1; // rng() 返回 1 的极端情况
    if (avoidLast && list.length > 1) {
      const last = lastByPool.get(pool);
      if (last === idx) idx = (idx + 1) % list.length;
    }
    lastByPool.set(pool, idx);
    return list[idx];
  }

  return function explain(level: number, ctx: HintContext): string {
    const pool = poolOf(ctx, level);
    const tpl = pick(pool);
    return formatTemplate(tpl, ctx);
  };
}

/** 默认实例（模块级，供技巧直接调用） */
export const explain = makeExplainer();

// ---------------------------------------------------------------------------
// 模板填充
// ---------------------------------------------------------------------------
function formatTemplate(tpl: string, ctx: HintContext): string {
  const kind = ctx.unitKind;
  let out = tpl;

  // 顺序重要：先替换长占位符，避免 {unit} 误匹配 {unitKind}
  out = out.split('{unitKind}').join(UNIT_KIND_NAME[kind]);
  out = out.split('{unit}').join(UNIT_DEMONSTRATIVE[kind]);
  out = out.split('{whole}').join(UNIT_WHOLE[kind]);
  out = out.split('{n}').join(String(ctx.size));

  if (ctx.value !== undefined) out = out.split('{v}').join(num(ctx.value));

  // 全量排除列表
  if (ctx.excludedValues && ctx.excludedValues.length) {
    out = out.split('{excluded}').join(ctx.excludedValues.map(num).join('、'));
    out = out.split('{excludedShort}').join(shortList(ctx.excludedValues));
  } else {
    out = out.split('{excluded}').join('其他数字');
    out = out.split('{excludedShort}').join('其他数字');
  }

  if (ctx.pairValues) {
    out = out.split('{a}').join(num(ctx.pairValues[0]));
    out = out.split('{b}').join(num(ctx.pairValues[1]));
  }

  // 兜底：未填充的占位符一律清掉，避免 UI 露出 "{v}"
  out = out.replace(/\{[a-zA-Z]+\}/g, '');
  return out.trim();
}

/** 长列表截断：超过 3 个只列前 3 个 + 「等」 */
function shortList(values: number[]): string {
  if (values.length <= 3) return values.map(num).join('、');
  return values.slice(0, 3).map(num).join('、') + '等';
}

/** 供测试/调试：列出所有模板 */
export function allTemplates(): Record<TemplatePool, readonly string[]> {
  return POOLS;
}

/** 供测试：暴露占位符白名单 */
export const PLACEHOLDER_WHITELIST = new Set([
  'unit',
  'unitKind',
  'whole',
  'v',
  'n',
  'excluded',
  'excludedShort',
  'a',
  'b',
]);
