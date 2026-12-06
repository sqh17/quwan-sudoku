#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
趣玩数独 —— 离线造题管线
================================================
规格依据：《趣玩数独 开发规格书 V1.0》§8

流程：
  1. 随机化回溯生成合法终盘
  2. 对称挖空 + 唯一解验证（计数求解器，上限 2）
  3. 5 级人类逻辑求解器模拟通关（卡住即丢弃）
  4. 按 maxLevel 自动打标分桶并导出

用法：
  python3 generate_levels.py --all --per-bucket 250 --out assets/levels
  python3 generate_levels.py --difficulty hard --per-bucket 3      # 抽样验证
  python3 generate_levels.py --verify assets/levels                # 仅校验
"""

import argparse
import json
import random
import sys
import time
from pathlib import Path

# ----------------------------------------------------------------------------
# 运行环境检查：本脚本仅依赖标准库，兼容 Python 3.8+
# （早期版本使用了 int.bit_count()，该 API 需 3.10+，现已替换为可移植实现）
# ----------------------------------------------------------------------------
if sys.version_info < (3, 8):
    sys.exit(f"需要 Python 3.8 及以上版本，当前为 {sys.version.split()[0]}")

_POPCOUNT = [bin(i).count("1") for i in range(1024)]


def popcount(x: int) -> int:
    """可移植的位计数（替代 3.10+ 的 int.bit_count）。"""
    return _POPCOUNT[x] if x < 1024 else bin(x).count("1")

# ----------------------------------------------------------------------------
# 宫格规格：size -> (boxH, boxW)
# ----------------------------------------------------------------------------
SPEC = {
    4: (2, 2),
    6: (2, 3),
    9: (3, 3),
}

TECH_NAMES = {
    1: "LAST_REMAINING",
    2: "HIDDEN_SINGLE_BOX",
    3: "HIDDEN_SINGLE_LINE",
    4: "NAKED_SINGLE",
    5: "POINTING_OR_PAIR",
}

# stop_givens: 挖空下限。None = 最大化挖空（题目最难）；
#              给定值 = 挖到提示数不低于该值就停（用于 EASY，避免盲目挖到无解难度）
# size_quota:  各宫格题量的精确配额。None = 按 sizes 随机（会导致数量偏差）
BUCKETS = {
    "intro":  {"sizes": [4, 6], "levels": [1, 2], "difficulty": 1,
               "stop_givens": None, "size_quota": {4: 125, 6: 125}},
    "easy":   {"sizes": [9],    "levels": [1, 2], "difficulty": 2,
               "stop_givens": 36,   "size_quota": None},
    "medium": {"sizes": [9],    "levels": [3, 4], "difficulty": 3,
               "stop_givens": None, "size_quota": None},
    "hard":   {"sizes": [9],    "levels": [5],    "difficulty": 4,
               "stop_givens": None, "size_quota": None},
}

ENTRY_TUTORIAL = {
    4: {"count": 20, "stop_givens": 10},
    6: {"count": 40, "stop_givens": 24},
}


# ----------------------------------------------------------------------------
# 基础工具
# ----------------------------------------------------------------------------
class Board:
    """盘面工具集：单元索引、候选集、唯一解计数。"""

    __slots__ = ("n", "bh", "bw", "nbc", "units", "peers")

    def __init__(self, n):
        self.n = n
        self.bh, self.bw = SPEC[n]
        self.nbc = n // self.bw
        self.units = self._build_units()
        self.peers = self._build_peers()

    def _build_units(self):
        n, bh, bw, nbc = self.n, self.bh, self.bw, self.nbc
        units = []
        for r in range(n):                                  # 行
            units.append(tuple(r * n + c for c in range(n)))
        for c in range(n):                                  # 列
            units.append(tuple(r * n + c for r in range(n)))
        for br in range(n // bh):                           # 宫
            for bc in range(nbc):
                units.append(tuple(
                    (br * bh + dr) * n + (bc * bw + dc)
                    for dr in range(bh) for dc in range(bw)
                ))
        return units

    def _build_peers(self):
        n = self.n
        peers = []
        for i in range(n * n):
            s = set()
            for u in self.units:
                if i in u:
                    s.update(u)
            s.discard(i)
            peers.append(tuple(s))
        return peers

    def box_of(self, i):
        r, c = divmod(i, self.n)
        return (r // self.bh) * self.nbc + (c // self.bw)

    # -- 唯一解计数（上限 limit）------------------------------------------
    def count_solutions(self, cells, limit=2):
        n, bh, bw, nbc = self.n, self.bh, self.bw, self.nbc
        rows = [0] * n
        cols = [0] * n
        boxes = [0] * n
        for i, v in enumerate(cells):
            if v:
                r, c = divmod(i, n)
                b = (r // bh) * nbc + (c // bw)
                bit = 1 << (v - 1)
                if rows[r] & bit or cols[c] & bit or boxes[b] & bit:
                    return 0
                rows[r] |= bit
                cols[c] |= bit
                boxes[b] |= bit

        full = (1 << n) - 1
        grid = list(cells)
        count = 0

        def bt():
            nonlocal count
            if count >= limit:
                return
            best = -1
            best_mask = 0
            best_cnt = n + 1
            for i in range(n * n):
                if grid[i] == 0:
                    r, c = divmod(i, n)
                    b = (r // bh) * nbc + (c // bw)
                    m = full & ~(rows[r] | cols[c] | boxes[b])
                    if m == 0:
                        return
                    cnt = popcount(m)
                    if cnt < best_cnt:
                        best_cnt = cnt
                        best = i
                        best_mask = m
                        if cnt == 1:
                            break
            if best < 0:
                count += 1
                return
            r, c = divmod(best, n)
            b = (r // bh) * nbc + (c // bw)
            m = best_mask
            while m:
                bit = m & -m
                m ^= bit
                v = bit.bit_length()
                grid[best] = v
                rows[r] |= bit
                cols[c] |= bit
                boxes[b] |= bit
                bt()
                grid[best] = 0
                rows[r] ^= bit
                cols[c] ^= bit
                boxes[b] ^= bit
                if count >= limit:
                    return

        bt()
        return count

    # -- 生成合法终盘（随机化 MRV 回溯）-----------------------------------
    def generate_full(self, rng):
        n, bh, bw, nbc = self.n, self.bh, self.bw, self.nbc
        full = (1 << n) - 1
        grid = [0] * (n * n)
        rows = [0] * n
        cols = [0] * n
        boxes = [0] * n

        def bt(pos):
            if pos == n * n:
                return True
            # 选候选最少的空格（MRV），平局随机
            best = -1
            best_mask = 0
            best_cnt = n + 1
            for i in range(n * n):
                if grid[i] == 0:
                    r, c = divmod(i, n)
                    b = (r // bh) * nbc + (c // bw)
                    m = full & ~(rows[r] | cols[c] | boxes[b])
                    if m == 0:
                        return False
                    cnt = popcount(m)
                    if cnt < best_cnt:
                        best_cnt = cnt
                        best = i
                        best_mask = m
                        if cnt == 1:
                            break
            if best < 0:
                return True
            r, c = divmod(best, n)
            b = (r // bh) * nbc + (c // bw)
            opts = [bit for bit in (1 << k for k in range(n)) if best_mask & bit]
            rng.shuffle(opts)
            for bit in opts:
                v = bit.bit_length()
                grid[best] = v
                rows[r] |= bit
                cols[c] |= bit
                boxes[b] |= bit
                if bt(pos + 1):
                    return True
                grid[best] = 0
                rows[r] ^= bit
                cols[c] ^= bit
                boxes[b] ^= bit
            return False

        bt(0)
        return grid


# ----------------------------------------------------------------------------
# 人类逻辑求解器（5 级技巧链）
# ----------------------------------------------------------------------------
class SolverState:
    __slots__ = ("n", "bh", "bw", "nbc", "grid", "cand")

    def __init__(self, board: Board, cells):
        self.n = board.n
        self.bh = board.bh
        self.bw = board.bw
        self.nbc = board.nbc
        self.grid = list(cells)
        self.cand = [0] * (self.n * self.n)
        self._recompute(board)

    def _recompute(self, board: Board):
        n, bh, bw, nbc = self.n, self.bh, self.bw, self.nbc
        full = (1 << n) - 1
        rows = [0] * n
        cols = [0] * n
        boxes = [0] * n
        for i, v in enumerate(self.grid):
            if v:
                r, c = divmod(i, n)
                b = (r // bh) * nbc + (c // bw)
                bit = 1 << (v - 1)
                rows[r] |= bit
                cols[c] |= bit
                boxes[b] |= bit
        for i, v in enumerate(self.grid):
            if v == 0:
                r, c = divmod(i, n)
                b = (r // bh) * nbc + (c // bw)
                self.cand[i] = full & ~(rows[r] | cols[c] | boxes[b])
            else:
                self.cand[i] = 0

    def is_solved(self):
        return all(v != 0 for v in self.grid)

    def place(self, board: Board, idx, v):
        self.grid[idx] = v
        self.cand[idx] = 0
        bit = 1 << (v - 1)
        for p in board.peers[idx]:
            if self.grid[p] == 0:
                self.cand[p] &= ~bit

    def eliminate(self, idx, v):
        bit = 1 << (v - 1)
        if self.cand[idx] & bit:
            self.cand[idx] &= ~bit
            return True
        return False


def t_last_remaining(board, st):
    """L1：某行/列/宫只剩 1 个空格。"""
    for unit in board.units:
        empties = [i for i in unit if st.grid[i] == 0]
        if len(empties) == 1:
            i = empties[0]
            m = st.cand[i]
            if m and popcount(m) == 1:
                v = m.bit_length()
                return {
                    "level": 1, "technique": TECH_NAMES[1],
                    "target": (i, v),
                    "evidence": [x for x in unit if x != i],
                    "eliminated": [],
                }
    return None


def _hidden_single(board, st, unit, level, name):
    n = st.n
    for v in range(1, n + 1):
        bit = 1 << (v - 1)
        spots = [i for i in unit if st.grid[i] == 0 and (st.cand[i] & bit)]
        if len(spots) == 1:
            i = spots[0]
            return {
                "level": level, "technique": name,
                "target": (i, v),
                "evidence": [x for x in unit if x != i and st.grid[x] == v],
                "eliminated": [],
            }
    return None


def t_hidden_single_box(board, st):
    """L2：宫内某数只剩一个可填格。"""
    n, bh, bw, nbc = st.n, st.bh, st.bw, st.nbc
    for br in range(n // bh):
        for bc in range(nbc):
            unit = tuple((br * bh + dr) * n + (bc * bw + dc)
                         for dr in range(bh) for dc in range(bw))
            r = _hidden_single(board, st, unit, 2, TECH_NAMES[2])
            if r:
                return r
    return None


def t_hidden_single_line(board, st):
    """L3：行/列内某数只剩一个可填格。"""
    n = st.n
    for r in range(n):
        unit = tuple(r * n + c for c in range(n))
        got = _hidden_single(board, st, unit, 3, TECH_NAMES[3])
        if got:
            return got
    for c in range(n):
        unit = tuple(r * n + c for r in range(n))
        got = _hidden_single(board, st, unit, 3, TECH_NAMES[3])
        if got:
            return got
    return None


def t_naked_single(board, st):
    """L4：某格候选集只剩 1 个。"""
    for i, v in enumerate(st.grid):
        if v == 0 and st.cand[i] and popcount(st.cand[i]) == 1:
            return {
                "level": 4, "technique": TECH_NAMES[4],
                "target": (i, st.cand[i].bit_length()),
                "evidence": [],
                "eliminated": [],
            }
    return None


def t_pointing_or_pair(board, st):
    """L5：区块摒除（Pointing/Claiming）+ 显性数对。仅排除候选，不填数。"""
    n, bh, bw, nbc = st.n, st.bh, st.bw, st.nbc

    # --- a) Pointing：宫内某数全落在同一行/列 → 排除该行/列宫外 ---
    for br in range(n // bh):
        for bc in range(nbc):
            cells = [(br * bh + dr) * n + (bc * bw + dc)
                     for dr in range(bh) for dc in range(bw)]
            for v in range(1, n + 1):
                bit = 1 << (v - 1)
                spots = [i for i in cells if st.grid[i] == 0 and (st.cand[i] & bit)]
                if len(spots) < 2:
                    continue
                rows = {i // n for i in spots}
                cols = {i % n for i in spots}
                if len(rows) == 1:
                    r = next(iter(rows))
                    elim = [i for i in range(r * n, r * n + n)
                            if i not in cells and st.grid[i] == 0 and (st.cand[i] & bit)]
                    if elim:
                        return {"level": 5, "technique": TECH_NAMES[5], "target": None,
                                "evidence": spots,
                                "eliminated": [(i, v) for i in elim]}
                if len(cols) == 1:
                    c = next(iter(cols))
                    elim = [r * n + c for r in range(n)
                            if (r * n + c) not in cells
                            and st.grid[r * n + c] == 0 and (st.cand[r * n + c] & bit)]
                    if elim:
                        return {"level": 5, "technique": TECH_NAMES[5], "target": None,
                                "evidence": spots,
                                "eliminated": [(i, v) for i in elim]}

    # --- b) Claiming：行/列内某数全落在同一宫 → 排除该宫其他格 ---
    for unit in board.units[:2 * n]:
        for v in range(1, n + 1):
            bit = 1 << (v - 1)
            spots = [i for i in unit if st.grid[i] == 0 and (st.cand[i] & bit)]
            if len(spots) < 2:
                continue
            boxes = {board.box_of(i) for i in spots}
            if len(boxes) == 1:
                b = next(iter(boxes))
                br, bc = divmod(b, nbc)
                box_cells = [(br * bh + dr) * n + (bc * bw + dc)
                             for dr in range(bh) for dc in range(bw)]
                elim = [i for i in box_cells if i not in unit
                        and st.grid[i] == 0 and (st.cand[i] & bit)]
                if elim:
                    return {"level": 5, "technique": TECH_NAMES[5], "target": None,
                            "evidence": spots,
                            "eliminated": [(i, v) for i in elim]}

    # --- c) 显性数对：同单元两格候选集完全相同且为 2 个 ---
    for unit in board.units:
        pair_map = {}
        for i in unit:
            if st.grid[i] == 0 and popcount(st.cand[i]) == 2:
                pair_map.setdefault(st.cand[i], []).append(i)
        for mask, cells in pair_map.items():
            if len(cells) == 2:
                elim = []
                for i in unit:
                    if i in cells or st.grid[i] != 0:
                        continue
                    for k in range(st.n):
                        bit = 1 << k
                        if (mask & bit) and (st.cand[i] & bit):
                            elim.append((i, k + 1))
                if elim:
                    return {"level": 5, "technique": TECH_NAMES[5], "target": None,
                            "evidence": list(cells),
                            "eliminated": elim}

    return None


CHAIN = [
    t_last_remaining,
    t_hidden_single_box,
    t_hidden_single_line,
    t_naked_single,
    t_pointing_or_pair,
]


def human_solve(board: Board, cells, max_steps=400):
    """返回 (max_level, steps) 或 None（卡住 = 需猜测）。"""
    st = SolverState(board, cells)
    max_level = 0
    steps = []
    seen = set()
    for _ in range(max_steps):
        if st.is_solved():
            return max_level, steps
        sig = (tuple(st.grid), tuple(st.cand))
        if sig in seen:
            return None
        seen.add(sig)

        hit = None
        for tech in CHAIN:
            hit = tech(board, st)
            if hit:
                break
        if hit is None:
            return None

        max_level = max(max_level, hit["level"])
        steps.append(hit)

        if hit["target"]:
            idx, v = hit["target"]
            st.place(board, idx, v)
        else:
            changed = False
            for idx, v in hit["eliminated"]:
                if st.eliminate(idx, v):
                    changed = True
            if not changed:
                return None
    return None


# ----------------------------------------------------------------------------
# 造题
# ----------------------------------------------------------------------------
def dig(board: Board, solution, rng, symmetric=True, stop_givens=None):
    """对称挖空 + 唯一解验证。返回挖空后的盘面。

    stop_givens: 提示数下限。挖空后提示数低于该值则跳过该对，用于控制难度。
    """
    n = board.n
    cells = list(solution)
    total = n * n

    if symmetric:
        pairs = []
        for i in range(total):
            j = total - 1 - i
            if i < j:
                pairs.append((i, j))
            elif i == j:
                pairs.append((i,))
        rng.shuffle(pairs)
    else:
        idx = list(range(total))
        rng.shuffle(idx)
        pairs = [(i,) for i in idx]

    givens = sum(1 for v in cells if v)
    for p in pairs:
        if stop_givens is not None and givens - len(p) < stop_givens:
            continue
        backup = [cells[i] for i in p]
        for i in p:
            cells[i] = 0
        if board.count_solutions(cells, limit=2) != 1:
            for i, v in zip(p, backup):
                cells[i] = v
        else:
            givens -= len(p)
    return cells


def make_puzzle(board: Board, rng, stop_givens=None):
    """生成一道题，返回 (puzzle, solution, max_level) 或 None。"""
    solution = board.generate_full(rng)
    puzzle = dig(board, solution, rng, stop_givens=stop_givens)
    got = human_solve(board, puzzle)
    if got is None:
        return None
    max_level, _ = got
    return puzzle, solution, max_level


def make_tutorial_puzzle(board: Board, rng, stop_givens, used):
    """生成一道人类求解器只需 L1 的教学题。"""
    solution = board.generate_full(rng)
    puzzle = dig(board, solution, rng, stop_givens=stop_givens)
    got = human_solve(board, puzzle)
    if got is None or got[0] != 1:
        return None
    key = to_str(puzzle)
    if key in used:
        return None
    used.add(key)
    return puzzle, solution


def classify(size, max_level):
    for name, cfg in BUCKETS.items():
        if size in cfg["sizes"] and max_level in cfg["levels"]:
            return name
    return None


def to_str(cells):
    return "".join(str(v) for v in cells)


# ----------------------------------------------------------------------------
# 主流程
# ----------------------------------------------------------------------------
def build_bucket(name, count, rng, max_attempts_factor=600, verbose=True,
                 used=None, id_prefix=None):
    """生成某一档题库。

    used: 全局去重集合（puzzle 字符串）。跨档、跨每日池共享，避免同一道题
          出现在多个文件中。命中重复则丢弃重试。
    """
    cfg = BUCKETS[name]
    boards = {s: Board(s) for s in cfg["sizes"]}
    quota = dict(cfg["size_quota"]) if cfg.get("size_quota") else None
    out = []
    attempts = 0
    limit = count * max_attempts_factor
    t0 = time.time()
    stop = cfg.get("stop_givens")
    if used is None:
        used = set()

    while len(out) < count and attempts < limit:
        # 按配额选宫格；配额耗尽则退化为随机
        if quota:
            avail = [s for s, q in quota.items() if q > 0]
            if not avail:
                break
            size = rng.choice(avail)
        else:
            size = rng.choice(cfg["sizes"])

        board = boards[size]
        attempts += 1
        got = make_puzzle(board, rng, stop_givens=stop)
        if got is None:
            continue
        puzzle, solution, max_level = got
        if classify(size, max_level) != name:
            continue

        key = to_str(puzzle)
        if key in used:                     # 跨文件去重
            continue
        used.add(key)

        out.append({
            "id": f"{id_prefix or name.upper()}_{len(out) + 1:03d}",
            "size": size,
            "maxLevel": max_level,
            "puzzle": key,
            "solution": to_str(solution),
        })
        if quota:
            quota[size] -= 1

        if verbose and count >= 20 and len(out) % max(1, count // 10) == 0:
            print(f"  [{name}] {len(out)}/{count}  attempts={attempts}  "
                  f"{time.time() - t0:.1f}s", flush=True)

    elapsed = time.time() - t0
    rate = len(out) / attempts if attempts else 0
    avg_g = (sum(sum(1 for ch in lv["puzzle"] if ch != "0") for lv in out) / len(out)) if out else 0
    print(f"  [{name}] 完成 {len(out)}/{count}  "
          f"尝试 {attempts} 次  命中率 {rate:.1%}  "
          f"均提示数 {avg_g:.1f}  耗时 {elapsed:.1f}s")
    return out, attempts, rate, elapsed


DAILY_PLAN = {"easy": 104, "medium": 156, "hard": 104}   # 合计 364
DAILY_PREFIX = {"easy": "DE", "medium": "DM", "hard": "DH"}


def build_daily(rng, out_dir: Path, used=None, verbose=True):
    """生成独立每日题库（规格书 §6.1：364 题，按周一~周日难度分池）。"""
    pools = {}
    t0 = time.time()
    if used is None:
        used = set()
    for name, cnt in DAILY_PLAN.items():
        if verbose:
            print(f"\n>>> 每日池 {name}（{cnt} 题）")
        levels, attempts, rate, elapsed = build_bucket(
            name, cnt, rng, verbose=False, used=used, id_prefix=DAILY_PREFIX[name])
        pools[name] = levels
        print(f"  [{name}] {len(levels)}/{cnt}  尝试 {attempts}  "
              f"命中率 {rate:.1%}  耗时 {elapsed:.1f}s")

    payload = {"version": 1, "pools": pools}
    path = out_dir / "daily.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8")
    total = sum(len(v) for v in pools.values())
    print(f"\n  写入 {path}  {path.stat().st_size / 1024:.1f} KB  "
          f"共 {total} 题  耗时 {time.time() - t0:.1f}s")
    return payload


def verify_daily(path: Path):
    """校验每日题库。"""
    data = json.loads(path.read_text(encoding="utf-8"))
    total_ok = total = 0
    problems = []
    for pool_name, levels in data["pools"].items():
        for lv in levels:
            total += 1
            board = Board(lv["size"])
            puzzle = [int(ch) for ch in lv["puzzle"]]
            solution = [int(ch) for ch in lv["solution"]]
            if board.count_solutions(solution, limit=2) != 1:
                problems.append(f"{lv['id']}: solution 非法")
                continue
            if any(p and p != s for p, s in zip(puzzle, solution)):
                problems.append(f"{lv['id']}: puzzle 与 solution 不一致")
                continue
            if board.count_solutions(puzzle, limit=2) != 1:
                problems.append(f"{lv['id']}: 非唯一解")
                continue
            got = human_solve(board, puzzle)
            if got is None:
                problems.append(f"{lv['id']}: 人类求解器卡住")
                continue
            if got[0] != lv["maxLevel"]:
                problems.append(f"{lv['id']}: maxLevel 不符")
                continue
            total_ok += 1
    return total_ok, total, problems


def verify_file(path: Path):
    """校验一个题库文件。"""
    data = json.loads(path.read_text(encoding="utf-8"))
    levels = data["levels"]
    ok = 0
    problems = []

    for lv in levels:
        size = lv["size"]
        board = Board(size)
        puzzle = [int(ch) for ch in lv["puzzle"]]
        solution = [int(ch) for ch in lv["solution"]]

        if len(puzzle) != size * size or len(solution) != size * size:
            problems.append(f"{lv['id']}: 长度错误")
            continue
        # 1) solution 合法
        if board.count_solutions(solution, limit=2) != 1:
            problems.append(f"{lv['id']}: solution 非法")
            continue
        # 2) puzzle 是 solution 子集
        if any(p and p != s for p, s in zip(puzzle, solution)):
            problems.append(f"{lv['id']}: puzzle 与 solution 不一致")
            continue
        # 3) 唯一解
        if board.count_solutions(puzzle, limit=2) != 1:
            problems.append(f"{lv['id']}: 非唯一解")
            continue
        # 4) 人类可解
        got = human_solve(board, puzzle)
        if got is None:
            problems.append(f"{lv['id']}: 人类求解器卡住")
            continue
        # 5) 分桶一致
        if got[0] != lv["maxLevel"]:
            problems.append(f"{lv['id']}: maxLevel 声明 {lv['maxLevel']} 实际 {got[0]}")
            continue
        ok += 1

    if path.stem == "intro":
        sizes = [lv.get("size") for lv in levels]
        if sizes != sorted(sizes):
            problems.append("intro.json: 4×4 必须全部排在 6×6 之前")
        if sizes.count(4) < ENTRY_TUTORIAL[4]["count"]:
            problems.append("intro.json: 4×4 教学题不足 20 道")
        if sizes.count(6) < ENTRY_TUTORIAL[6]["count"]:
            problems.append("intro.json: 6×6 教学题不足 40 道")
        tutorial4 = [lv for lv in levels if lv["size"] == 4][:ENTRY_TUTORIAL[4]["count"]]
        tutorial6 = [lv for lv in levels if lv["size"] == 6][:ENTRY_TUTORIAL[6]["count"]]
        if any(lv["maxLevel"] != 1 for lv in tutorial4):
            problems.append("intro.json: 前 20 道 4×4 教学题必须全部是 L1")
        if any(lv["maxLevel"] != 1 for lv in tutorial6):
            problems.append("intro.json: 前 40 道 6×6 教学题必须全部是 L1")

    return ok, len(levels), problems


def upgrade_entry_tutorial(path: Path, seed: int):
    """保留 ID，替换入门教学题为 L1，并保持 4×4 → 6×6 顺序。"""
    data = json.loads(path.read_text(encoding="utf-8"))
    levels = data["levels"]
    levels.sort(key=lambda lv: (lv["size"], int(lv["id"].split("_")[-1])))

    tutorial4 = [lv for lv in levels if lv["size"] == 4][:ENTRY_TUTORIAL[4]["count"]]
    tutorial6 = [lv for lv in levels if lv["size"] == 6][:ENTRY_TUTORIAL[6]["count"]]
    if len(tutorial4) < ENTRY_TUTORIAL[4]["count"] or len(tutorial6) < ENTRY_TUTORIAL[6]["count"]:
        raise RuntimeError("intro.json 中的 4×4 / 6×6 数量不足，无法生成教学题")

    replace_ids = {lv["id"] for lv in tutorial4 + tutorial6}
    used = {lv["puzzle"] for lv in levels if lv["id"] not in replace_ids}
    for name in ("easy", "medium", "hard", "daily"):
        p = path.parent / f"{name}.json"
        if not p.exists():
            continue
        other = json.loads(p.read_text(encoding="utf-8"))
        if "pools" in other:
            used.update(lv["puzzle"] for pool in other["pools"].values() for lv in pool)
        else:
            used.update(lv["puzzle"] for lv in other.get("levels", []))

    rng = random.Random(seed ^ 0x45A17)
    boards = {4: Board(4), 6: Board(6)}
    stats = {}
    for size, tutorial in ((4, tutorial4), (6, tutorial6)):
        stop = ENTRY_TUTORIAL[size]["stop_givens"]
        attempts = 0
        made = 0
        while made < len(tutorial) and attempts < 100000:
            attempts += 1
            got = make_tutorial_puzzle(boards[size], rng, stop, used)
            if got is None:
                continue
            puzzle, solution = got
            target = tutorial[made]
            target["puzzle"] = to_str(puzzle)
            target["solution"] = to_str(solution)
            target["maxLevel"] = 1
            made += 1
        if made != len(tutorial):
            raise RuntimeError(f"{size}×{size} 教学题生成不足：{made}/{len(tutorial)}")
        stats[size] = {"count": made, "attempts": attempts, "stopGivens": stop}

    levels.sort(key=lambda lv: (lv["size"], int(lv["id"].split("_")[-1])))
    data["levels"] = levels
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return stats


def verify_cross_file(d: Path):
    """跨文件去重校验：同一道题不得出现在两个文件中。"""
    seen = {}
    dup = []
    files = [d / f"{n}.json" for n in BUCKETS] + [d / "daily.json"]
    for p in files:
        if not p.exists():
            continue
        data = json.loads(p.read_text(encoding="utf-8"))
        if "pools" in data:
            items = [(f"{p.stem}:{k}", lv)
                     for k, pool in data["pools"].items() for lv in pool]
        else:
            items = [(p.stem, lv) for lv in data["levels"]]
        for src, lv in items:
            key = lv["puzzle"]
            if key in seen:
                dup.append((lv["id"], src, seen[key]))
            else:
                seen[key] = f"{lv['id']}@{src}"
    return len(seen), dup


def main():
    ap = argparse.ArgumentParser(description="趣玩数独 离线造题管线")
    ap.add_argument("--all", action="store_true", help="生成全部四档")
    ap.add_argument("--daily", action="store_true", help="生成每日题库（364 题）")
    ap.add_argument("--difficulty", choices=list(BUCKETS), help="只生成某一档")
    ap.add_argument("--per-bucket", type=int, default=5, help="每档题量")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--out", default="assets/levels")
    ap.add_argument("--verify", metavar="DIR", help="仅校验已有题库")
    ap.add_argument(
        "--upgrade-entry-tutorial",
        action="store_true",
        help="保留 ID，将入门前 20 道 4×4 与前 40 道 6×6 升级为 L1 教学题",
    )
    args = ap.parse_args()

    if args.verify:
        d = Path(args.verify)
        total_ok = total = 0
        for name in BUCKETS:
            p = d / f"{name}.json"
            if not p.exists():
                print(f"跳过 {p}（不存在）")
                continue
            ok, cnt, probs = verify_file(p)
            total_ok += ok
            total += cnt
            status = "OK" if not probs else f"FAIL({len(probs)})"
            print(f"{p.name}: {ok}/{cnt} 通过  {status}")
            for msg in probs[:10]:
                print(f"    - {msg}")

        dp = d / "daily.json"
        if dp.exists():
            ok, cnt, probs = verify_daily(dp)
            total_ok += ok
            total += cnt
            status = "OK" if not probs else f"FAIL({len(probs)})"
            print(f"{dp.name}: {ok}/{cnt} 通过  {status}")
            for msg in probs[:10]:
                print(f"    - {msg}")

        print(f"\n合计 {total_ok}/{total} 通过")

        uniq, dup = verify_cross_file(d)
        if dup:
            print(f"跨文件去重: FAIL —— {len(dup)} 道重复")
            for a, sa, b in dup[:10]:
                print(f"    - {a}@{sa} 与 {b} 重复")
        else:
            print(f"跨文件去重: OK —— {uniq} 题全部唯一")

        ok_all = total_ok == total and not dup
        return 0 if ok_all else 1

    if args.upgrade_entry_tutorial:
        out_dir = Path(args.out)
        seed = args.seed if args.seed is not None else int(time.time())
        path = out_dir / "intro.json"
        print(f"seed = {seed}")
        stats = upgrade_entry_tutorial(path, seed)
        print(
            f"入门教学题已升级：4×4 {stats[4]['count']} 道 / "
            f"6×6 {stats[6]['count']} 道"
        )
        ok, cnt, probs = verify_file(path)
        uniq, dup = verify_cross_file(out_dir)
        print(f"intro.json: {ok}/{cnt} 通过  {'OK' if not probs else f'FAIL({len(probs)})'}")
        print(f"跨文件去重: {'OK' if not dup else f'FAIL({len(dup)})'} —— {uniq} 题")
        return 0 if not probs and not dup else 1

    if not args.all and not args.difficulty and not args.daily:
        ap.error("需指定 --all / --daily / --difficulty")

    seed = args.seed if args.seed is not None else int(time.time())
    rng = random.Random(seed)
    print(f"seed = {seed}")

    names = list(BUCKETS) if args.all else ([args.difficulty] if args.difficulty else [])
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 跨文件去重集合：所有档位与每日池共享
    used = set()

    def load_used(paths):
        for p in paths:
            if not p.exists():
                continue
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                continue
            if "pools" in data:
                for pool in data["pools"].values():
                    used.update(lv["puzzle"] for lv in pool)
            else:
                used.update(lv["puzzle"] for lv in data.get("levels", []))
        return len(used)

    # 预加载"本次不生成"的既有题库，保证分两次运行时也能跨文件去重
    if args.daily:
        n = load_used([out_dir / f"{k}.json" for k in BUCKETS])
        if n:
            print(f"已加载既有主线题库 {n} 题用于去重")
    if args.all:
        n = load_used([out_dir / "daily.json"])
        if n:
            print(f"已加载既有每日题库 {n} 题用于去重")

    if args.daily:
        # 每日池使用派生种子，避免与主线共用同一条随机序列导致题目重复
        daily_rng = random.Random(seed ^ 0x5F3759DF)
        build_daily(daily_rng, out_dir, used=used)
        if not names:
            return 0

    stats = {}
    t0 = time.time()
    for name in names:
        print(f"\n>>> 生成 {name}（目标 {args.per_bucket} 题）")
        levels, attempts, rate, elapsed = build_bucket(
            name, args.per_bucket, rng, used=used)
        if name == "intro":
            # 教学线按 4×4 → 6×6，固定输出顺序，避免重新生成后退回混排。
            levels.sort(key=lambda lv: (lv["size"], int(lv["id"].split("_")[-1])))
        stats[name] = {"count": len(levels), "attempts": attempts,
                       "hitRate": rate, "elapsed": elapsed}

        payload = {
            "version": 1,
            "difficulty": BUCKETS[name]["difficulty"],
            "levels": levels,
        }
        path = out_dir / f"{name}.json"
        path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8")
        print(f"  写入 {path}  {path.stat().st_size / 1024:.1f} KB")

    total_time = time.time() - t0
    print("\n" + "=" * 68)
    print("汇总")
    print("=" * 68)
    print(f"{'档位':<8}{'题量':>6}{'尝试':>8}{'命中率':>9}{'单题耗时':>11}{'均提示数':>10}")
    total_levels = 0
    total_attempts = 0
    for name in names:
        s = stats[name]
        total_levels += s["count"]
        total_attempts += s["attempts"]
        per = s["elapsed"] / s["count"] if s["count"] else 0
        print(f"{name:<8}{s['count']:>6}{s['attempts']:>8}"
              f"{s['hitRate']:>8.1%}{per:>10.2f}s{'':>10}")
    print(f"\n总题量 {total_levels}  总尝试 {total_attempts}  总耗时 {total_time:.1f}s")
    if total_levels:
        print(f"平均单题 {total_time / total_levels:.2f}s  "
              f"（含所有失败尝试）")

    # 线性外推到 250 题/档
    if args.per_bucket and args.all:
        scale = 250 / args.per_bucket
        print(f"按此速率生成 250 题/档（共 1000 题）预计 "
              f"{total_time * scale / 60:.1f} 分钟")
    return 0


if __name__ == "__main__":
    sys.exit(main())
