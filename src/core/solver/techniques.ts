/**
 * 5 级技巧链 —— 逐函数对照 tools/generate_levels.py 移植
 *
 * ⚠️ 移植铁律：**遍历顺序必须与 Python 版完全一致**。
 * 因为 human_solve 取「第一个命中的技巧」，同一盘面若多个技巧同时可用，
 * 命中哪一个取决于遍历顺序。顺序不同 → 难度打标不同 → 回归测试失败。
 *
 * 文案由 explain.ts 的模板库生成（§7.3 要求每级 ≥3 套随机选取），
 * 本文件只负责产出结构化 HintContext。
 */

import type {
  HintContext,
  HintStep,
  SolverState,
  Technique,
  TechniqueName,
  UnitKind,
} from './types';
import type { Geometry } from './geometry';
import { boxCells, getGeometry } from './geometry';
import { explain as defaultExplain } from './explain';

export function popcount(x: number): number {
  let v = x - ((x >> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >> 2) & 0x33333333);
  v = (v + (v >> 4)) & 0x0f0f0f0f;
  return (v * 0x01010101) >> 24;
}

/** 最低位 bit 的位序（1-based，对应数值 v）：mask=0b1000 → 4 */
export function bitToValue(bit: number): number {
  return 31 - Math.clz32(bit) + 1;
}

function rc(idx: number, n: number) {
  return { r: Math.floor(idx / n), c: idx % n };
}

/** 掩码 → 数字数组（升序） */
function maskToValues(mask: number): number[] {
  const out: number[] = [];
  let m = mask;
  while (m) {
    const bit = m & -m;
    out.push(bitToValue(bit));
    m ^= bit;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 文案生成器注入点
//
// 技巧本身不持有状态，但「避免连续重复同一模板」需要跨调用记忆，
// 所以由外部注入一个 explainer。默认用模块级共享实例。
// ---------------------------------------------------------------------------
export type Explainer = (level: number, ctx: HintContext) => string;

let explainer: Explainer = defaultExplain;

/** 替换文案生成器（UI 层每局开始时调一次，传入带 avoidLast 的实例） */
export function setExplainer(fn: Explainer): void {
  explainer = fn;
}

export function getExplainer(): Explainer {
  return explainer;
}

// ---------------------------------------------------------------------------
// L1 最后余数：某行/列/宫仅剩 1 个空格
// ---------------------------------------------------------------------------
export const lastRemaining: Technique = {
  level: 1,
  name: 'LAST_REMAINING',
  find(st: SolverState): HintStep | null {
    const geo = getGeometry(st.size);
    const n = st.size;
    for (let ui = 0; ui < geo.units.length; ui++) {
      const unit = geo.units[ui];
      let emptyIdx = -1;
      let emptyCount = 0;
      for (const i of unit) {
        if (st.grid[i] === 0) {
          emptyCount++;
          emptyIdx = i;
          if (emptyCount > 1) break;
        }
      }
      if (emptyCount !== 1) continue;

      const m = st.candidates[emptyIdx];
      if (!m || popcount(m) !== 1) continue;

      const value = bitToValue(m);
      const kind: UnitKind = ui < n ? 'row' : ui < 2 * n ? 'col' : 'box';
      const ctx: HintContext = {
        size: n,
        unitKind: kind,
        unitIndex: kind === 'box' ? ui - 2 * n : kind === 'col' ? ui - n : ui,
        value,
      };
      return {
        level: 1,
        technique: 'LAST_REMAINING',
        targetCell: rc(emptyIdx, n),
        targetValue: value,
        evidenceCells: unit.filter((x) => x !== emptyIdx).map((x) => rc(x, n)),
        eliminatedCells: [],
        explanation: explainer(1, ctx),
        context: ctx,
      };
    }
    return null;
  },
};

// ---------------------------------------------------------------------------
// L2/L3 共用：某单元内数字 v 只剩一个可填格
// ---------------------------------------------------------------------------
function hiddenSingleIn(
  st: SolverState,
  unit: readonly number[],
  unitIndex: number,
  level: number,
  name: TechniqueName,
  kind: UnitKind
): HintStep | null {
  const n = st.size;
  for (let v = 1; v <= n; v++) {
    const bit = 1 << (v - 1);
    let spot = -1;
    let count = 0;
    for (const i of unit) {
      if (st.grid[i] === 0 && (st.candidates[i] & bit) !== 0) {
        count++;
        spot = i;
        if (count > 1) break;
      }
    }
    if (count !== 1) continue;

    const ctx: HintContext = { size: n, unitKind: kind, unitIndex, value: v };
    return {
      level,
      technique: name,
      targetCell: rc(spot, n),
      targetValue: v,
      evidenceCells: unit.filter((x) => x !== spot && st.grid[x] === v).map((x) => rc(x, n)),
      eliminatedCells: [],
      explanation: explainer(level, ctx),
      context: ctx,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// L2 宫内排除
// ---------------------------------------------------------------------------
export const hiddenSingleBox: Technique = {
  level: 2,
  name: 'HIDDEN_SINGLE_BOX',
  find(st: SolverState): HintStep | null {
    const geo = getGeometry(st.size);
    const boxCount = geo.units.length - 2 * st.size;
    for (let b = 0; b < boxCount; b++) {
      const unit = geo.units[2 * st.size + b];
      const got = hiddenSingleIn(st, unit, b, 2, 'HIDDEN_SINGLE_BOX', 'box');
      if (got) return got;
    }
    return null;
  },
};

// ---------------------------------------------------------------------------
// L3 行列排除
// ---------------------------------------------------------------------------
export const hiddenSingleLine: Technique = {
  level: 3,
  name: 'HIDDEN_SINGLE_LINE',
  find(st: SolverState): HintStep | null {
    const geo = getGeometry(st.size);
    const n = st.size;
    for (let r = 0; r < n; r++) {
      const got = hiddenSingleIn(st, geo.units[r], r, 3, 'HIDDEN_SINGLE_LINE', 'row');
      if (got) return got;
    }
    for (let c = 0; c < n; c++) {
      const got = hiddenSingleIn(st, geo.units[n + c], c, 3, 'HIDDEN_SINGLE_LINE', 'col');
      if (got) return got;
    }
    return null;
  },
};

// ---------------------------------------------------------------------------
// L4 唯余
// ---------------------------------------------------------------------------
export const nakedSingle: Technique = {
  level: 4,
  name: 'NAKED_SINGLE',
  find(st: SolverState): HintStep | null {
    const geo = getGeometry(st.size);
    const n = st.size;
    for (let i = 0; i < st.grid.length; i++) {
      if (st.grid[i] !== 0) continue;
      const m = st.candidates[i];
      if (!m || popcount(m) !== 1) continue;

      const value = bitToValue(m);
      // 「已排除的数字」= 关联格中已填数字的并集（真正造成排除的那些）
      let seen = 0;
      for (const p of geo.peers[i]) {
        if (st.grid[p] !== 0) seen |= 1 << (st.grid[p] - 1);
      }
      const excludedValues = maskToValues(seen);
      const { r, c } = rc(i, n);
      const ctx: HintContext = {
        size: n,
        unitKind: 'row',
        unitIndex: r,
        value,
        excludedValues,
      };
      return {
        level: 4,
        technique: 'NAKED_SINGLE',
        targetCell: { r, c },
        targetValue: value,
        evidenceCells: geo.peers[i].filter((p) => st.grid[p] !== 0).map((p) => rc(p, n)),
        eliminatedCells: [],
        explanation: explainer(4, ctx),
        context: ctx,
      };
    }
    return null;
  },
};

// ---------------------------------------------------------------------------
// L5 区块摒除（Pointing / Claiming）+ 显性数对 —— 仅排除候选，不填数
// ---------------------------------------------------------------------------
export const pointingOrPair: Technique = {
  level: 5,
  name: 'POINTING_OR_PAIR',
  find(st: SolverState): HintStep | null {
    const geo = getGeometry(st.size);
    const n = st.size;
    const boxCount = geo.units.length - 2 * n;

    // --- a) Pointing：宫内某数全落在同一行/列 → 排除该行/列宫外 ---
    for (let b = 0; b < boxCount; b++) {
      const cells = geo.units[2 * n + b];
      const cellSet = new Set(cells);
      for (let v = 1; v <= n; v++) {
        const bit = 1 << (v - 1);
        const spots: number[] = [];
        for (const i of cells) {
          if (st.grid[i] === 0 && (st.candidates[i] & bit) !== 0) spots.push(i);
        }
        if (spots.length < 2) continue;

        const rowSet = new Set(spots.map((i) => Math.floor(i / n)));
        const colSet = new Set(spots.map((i) => i % n));

        if (rowSet.size === 1) {
          const r = Math.floor(spots[0] / n);
          const elim: Array<{ i: number; v: number }> = [];
          for (let i = r * n; i < r * n + n; i++) {
            if (!cellSet.has(i) && st.grid[i] === 0 && (st.candidates[i] & bit) !== 0) {
              elim.push({ i, v });
            }
          }
          if (elim.length) return elimStep(geo, spots, elim, 'row', r, v, 'pointing');
        }
        if (colSet.size === 1) {
          const c = spots[0] % n;
          const elim: Array<{ i: number; v: number }> = [];
          for (let rr = 0; rr < n; rr++) {
            const i = rr * n + c;
            if (!cellSet.has(i) && st.grid[i] === 0 && (st.candidates[i] & bit) !== 0) {
              elim.push({ i, v });
            }
          }
          if (elim.length) return elimStep(geo, spots, elim, 'col', c, v, 'pointing');
        }
      }
    }

    // --- b) Claiming：行/列内某数全落在同一宫 → 排除该宫其他格 ---
    for (let ui = 0; ui < 2 * n; ui++) {
      const unit = geo.units[ui];
      const unitSet = new Set(unit);
      for (let v = 1; v <= n; v++) {
        const bit = 1 << (v - 1);
        const spots: number[] = [];
        for (const i of unit) {
          if (st.grid[i] === 0 && (st.candidates[i] & bit) !== 0) spots.push(i);
        }
        if (spots.length < 2) continue;

        const boxSet = new Set(spots.map((i) => geo.boxOf[i]));
        if (boxSet.size !== 1) continue;

        const boxIdx = geo.boxOf[spots[0]];
        const bcells = boxCells(geo, boxIdx);
        const elim: Array<{ i: number; v: number }> = [];
        for (const i of bcells) {
          if (!unitSet.has(i) && st.grid[i] === 0 && (st.candidates[i] & bit) !== 0) {
            elim.push({ i, v });
          }
        }
        if (elim.length) {
          const kind: UnitKind = ui < n ? 'row' : 'col';
          const idx = kind === 'row' ? ui : ui - n;
          return elimStep(geo, spots, elim, kind, idx, v, 'claiming');
        }
      }
    }

    // --- c) 显性数对：同单元两格候选集完全相同且为 2 个 ---
    for (let ui = 0; ui < geo.units.length; ui++) {
      const unit = geo.units[ui];
      const pairMap = new Map<number, number[]>();
      for (const i of unit) {
        if (st.grid[i] === 0 && popcount(st.candidates[i]) === 2) {
          const arr = pairMap.get(st.candidates[i]);
          if (arr) arr.push(i);
          else pairMap.set(st.candidates[i], [i]);
        }
      }
      for (const [mask, cells] of pairMap) {
        if (cells.length !== 2) continue;
        const cellSet = new Set(cells);
        const elim: Array<{ i: number; v: number }> = [];
        for (const i of unit) {
          if (cellSet.has(i) || st.grid[i] !== 0) continue;
          for (let k = 0; k < n; k++) {
            const bit = 1 << k;
            if ((mask & bit) !== 0 && (st.candidates[i] & bit) !== 0) {
              elim.push({ i, v: k + 1 });
            }
          }
        }
        if (elim.length) {
          const vals = maskToValues(mask);
          const kind: UnitKind = ui < n ? 'row' : ui < 2 * n ? 'col' : 'box';
          const idx = kind === 'box' ? ui - 2 * n : kind === 'col' ? ui - n : ui;
          const ctx: HintContext = {
            size: n,
            unitKind: kind,
            unitIndex: idx,
            pairValues: [vals[0], vals[1]],
            excludedValues: vals,
            subType: 'pair',
          };
          return {
            level: 5,
            technique: 'POINTING_OR_PAIR',
            evidenceCells: cells.map((i) => rc(i, n)),
            eliminatedCells: elim.map((e) => ({ ...rc(e.i, n), val: e.v })),
            explanation: explainer(5, ctx),
            context: ctx,
          };
        }
      }
    }

    return null;
  },
};

function elimStep(
  geo: Geometry,
  evidence: number[],
  elim: Array<{ i: number; v: number }>,
  unitKind: UnitKind,
  unitIndex: number,
  value: number,
  subType: 'pointing' | 'claiming'
): HintStep {
  const n = geo.n;
  const ctx: HintContext = {
    size: n,
    unitKind,
    unitIndex,
    value,
    excludedValues: [value],
    subType,
  };
  return {
    level: 5,
    technique: 'POINTING_OR_PAIR',
    evidenceCells: evidence.map((i) => rc(i, n)),
    eliminatedCells: elim.map((e) => ({ ...rc(e.i, n), val: e.v })),
    explanation: explainer(5, ctx),
    context: ctx,
  };
}

// ---------------------------------------------------------------------------
// 技巧注册表
// ---------------------------------------------------------------------------
export const CHAIN: Technique[] = [
  lastRemaining,
  hiddenSingleBox,
  hiddenSingleLine,
  nakedSingle,
  pointingOrPair,
].sort((a, b) => a.level - b.level);
