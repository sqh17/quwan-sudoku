/**
 * 盘面几何工具 —— 对齐 Python 版 Board（units / peers / boxOf）
 *
 * 所有索引均为「行优先一维下标」：idx = r * n + c
 * 单元顺序必须与 Python 版完全一致（行 → 列 → 宫），否则技巧命中顺序不同，
 * 会导致 maxLevel 判定出现偏差，回归测试直接失败。
 */

export interface Geometry {
  readonly n: number;
  readonly boxH: number;
  readonly boxW: number;
  /** 每行宫数 = n / boxW */
  readonly boxesPerRow: number;
  /** 单元列表：前 n 个是行，接着 n 个是列，之后是宫（行优先顺序） */
  readonly units: readonly (readonly number[])[];
  /** 每个格子的关联格（同行/列/宫，不含自身） */
  readonly peers: readonly (readonly number[])[];
  /** 格子 → 宫编号 */
  readonly boxOf: Int8Array;
}

const BOX_SPEC: Record<number, [number, number]> = {
  4: [2, 2],
  6: [2, 3],
  9: [3, 3],
};

const cache = new Map<number, Geometry>();

export function getGeometry(n: number): Geometry {
  const hit = cache.get(n);
  if (hit) return hit;

  const spec = BOX_SPEC[n];
  if (!spec) throw new Error(`不支持的宫格尺寸: ${n}`);
  const [boxH, boxW] = spec;
  const boxesPerRow = n / boxW;
  const boxesPerCol = n / boxH;

  const units: number[][] = [];
  // 行
  for (let r = 0; r < n; r++) {
    const u: number[] = [];
    for (let c = 0; c < n; c++) u.push(r * n + c);
    units.push(u);
  }
  // 列
  for (let c = 0; c < n; c++) {
    const u: number[] = [];
    for (let r = 0; r < n; r++) u.push(r * n + c);
    units.push(u);
  }
  // 宫（先按宫行，再按宫列 —— 与 Python 一致）
  for (let br = 0; br < boxesPerCol; br++) {
    for (let bc = 0; bc < boxesPerRow; bc++) {
      const u: number[] = [];
      for (let dr = 0; dr < boxH; dr++) {
        for (let dc = 0; dc < boxW; dc++) {
          u.push((br * boxH + dr) * n + (bc * boxW + dc));
        }
      }
      units.push(u);
    }
  }

  // peers
  const peers: number[][] = [];
  for (let i = 0; i < n * n; i++) {
    const s = new Set<number>();
    for (const u of units) {
      if (u.indexOf(i) !== -1) for (const x of u) s.add(x);
    }
    s.delete(i);
    // 排序保证遍历顺序确定
    peers.push(Array.from(s).sort((a, b) => a - b));
  }

  // boxOf
  const boxOf = new Int8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n);
    const c = i % n;
    boxOf[i] = Math.floor(r / boxH) * boxesPerRow + Math.floor(c / boxW);
  }

  const geo: Geometry = {
    n,
    boxH,
    boxW,
    boxesPerRow,
    units,
    peers,
    boxOf,
  };
  cache.set(n, geo);
  return geo;
}

/** 宫编号 → 该宫包含的格子（顺序与 units 中的宫单元一致） */
export function boxCells(geo: Geometry, boxIndex: number): number[] {
  const br = Math.floor(boxIndex / geo.boxesPerRow);
  const bc = boxIndex % geo.boxesPerRow;
  const out: number[] = [];
  for (let dr = 0; dr < geo.boxH; dr++) {
    for (let dc = 0; dc < geo.boxW; dc++) {
      out.push((br * geo.boxH + dr) * geo.n + (bc * geo.boxW + dc));
    }
  }
  return out;
}
