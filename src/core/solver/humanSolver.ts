/**
 * 人类逻辑求解器主循环 —— 对齐 Python 版 human_solve / SolverState
 *
 * 关键行为（与 Python 完全一致）：
 *  1. 每轮按 CHAIN 顺序找第一个命中的技巧，命中即执行、不继续找更高级技巧
 *  2. 记录本轮命中的最高 level，最终 maxLevel = 全程最大值
 *  3. 有 targetCell → 填数；无 targetCell（L5）→ 执行候选排除
 *  4. L5 若排除后盘面毫无变化 → 判定卡住（防死循环）
 *  5. 用 (grid, candidates) 快照做重复状态检测，回到旧状态即判定卡住
 */

import type { HintStep, SolverState, Technique } from './types';
import { CHAIN, popcount } from './techniques';
import { getGeometry } from './geometry';

export interface SolveResult {
  /** 0 表示无需任何技巧即已完成（空盘面不可能出现，仅防御） */
  maxLevel: number;
  steps: HintStep[];
}

export function createState(cells: ArrayLike<number>): SolverState {
  const n = Math.round(Math.sqrt(cells.length));
  const geo = getGeometry(n);
  const grid = new Int8Array(cells);
  const state: SolverState = {
    size: n,
    boxH: geo.boxH,
    boxW: geo.boxW,
    grid,
    candidates: new Int16Array(n * n),
  };
  recomputeCandidates(state);
  return state;
}

/** 全量重算候选集（对应 Python _recompute） */
export function recomputeCandidates(st: SolverState): void {
  const n = st.size;
  const full = (1 << n) - 1;
  const rows = new Int32Array(n);
  const cols = new Int32Array(n);
  const boxes = new Int32Array(n);
  const geo = getGeometry(n);

  for (let i = 0; i < st.grid.length; i++) {
    const v = st.grid[i];
    if (v) {
      const bit = 1 << (v - 1);
      rows[Math.floor(i / n)] |= bit;
      cols[i % n] |= bit;
      boxes[geo.boxOf[i]] |= bit;
    }
  }
  for (let i = 0; i < st.grid.length; i++) {
    if (st.grid[i] === 0) {
      const r = Math.floor(i / n);
      const c = i % n;
      st.candidates[i] = full & ~(rows[r] | cols[c] | boxes[geo.boxOf[i]]);
    } else {
      st.candidates[i] = 0;
    }
  }
}

/** 填数 + 增量更新关联格候选（对应 Python place） */
export function place(st: SolverState, idx: number, v: number): void {
  st.grid[idx] = v;
  st.candidates[idx] = 0;
  const bit = 1 << (v - 1);
  const geo = getGeometry(st.size);
  for (const p of geo.peers[idx]) {
    if (st.grid[p] === 0) st.candidates[p] &= ~bit;
  }
}

/** 排除单个候选；返回是否真的发生了变化 */
export function eliminate(st: SolverState, idx: number, v: number): boolean {
  const bit = 1 << (v - 1);
  if ((st.candidates[idx] & bit) !== 0) {
    st.candidates[idx] &= ~bit;
    return true;
  }
  return false;
}

export function isSolved(st: SolverState): boolean {
  for (let i = 0; i < st.grid.length; i++) if (st.grid[i] === 0) return false;
  return true;
}

/** 取第一个命中的技巧（对应 Python 内层 for 循环） */
export function solveStep(st: SolverState, chain: Technique[] = CHAIN): HintStep | null {
  for (const t of chain) {
    const step = t.find(st);
    if (step) return step;
  }
  return null;
}

/**
 * 模拟人类完整解一道题。
 * @returns 解出则返回 { maxLevel, steps }；卡住（需猜测）返回 null
 */
export function humanSolve(
  cells: ArrayLike<number>,
  maxSteps = 400,
  chain: Technique[] = CHAIN
): SolveResult | null {
  const st = createState(cells);
  let maxLevel = 0;
  const steps: HintStep[] = [];
  const seen = new Set<string>();

  for (let iter = 0; iter < maxSteps; iter++) {
    if (isSolved(st)) return { maxLevel, steps };

    const sig = signature(st);
    if (seen.has(sig)) return null; // 状态回环 → 卡住
    seen.add(sig);

    const hit = solveStep(st, chain);
    if (!hit) return null;

    if (hit.level > maxLevel) maxLevel = hit.level;
    steps.push(hit);

    if (hit.targetCell && hit.targetValue !== undefined) {
      const idx = hit.targetCell.r * st.size + hit.targetCell.c;
      place(st, idx, hit.targetValue);
    } else {
      let changed = false;
      for (const e of hit.eliminatedCells) {
        if (eliminate(st, e.r * st.size + e.c, e.val)) changed = true;
      }
      if (!changed) return null;
    }
  }
  return null;
}

function signature(st: SolverState): string {
  // grid + candidates 拼接；用 String.fromCharCode 保持紧凑
  let s = '';
  for (let i = 0; i < st.grid.length; i++) s += String.fromCharCode(st.grid[i]);
  s += '|';
  for (let i = 0; i < st.candidates.length; i++) s += String.fromCharCode(st.candidates[i]);
  return s;
}

/** 调试用：导出盘面候选数量分布 */
export function candidateStats(st: SolverState): Record<number, number> {
  const out: Record<number, number> = {};
  for (let i = 0; i < st.grid.length; i++) {
    if (st.grid[i] !== 0) continue;
    const c = popcount(st.candidates[i]);
    out[c] = (out[c] || 0) + 1;
  }
  return out;
}
