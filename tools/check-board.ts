/**
 * BoardModel 规则回归 —— 对齐规格书 §5.3 ~ §5.7
 *
 * 这些规则是玩法的地基，且大多「看起来对但边界错」：
 *  - 错误数字绝不能写进盘面（否则 remainingCount 全错）
 *  - 撤销不能退红心（否则无限试错）
 *  - 笔记不参与通关判定
 *  - 题面格不能被擦除/覆盖
 *
 * 用纯逻辑跑，不需要 Canvas，可在 CI 里秒级验证。
 *
 * 用法：npx tsx tools/check-board.ts
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { BoardModel } from '../src/core/BoardModel';
import type { Level } from '../src/managers/LevelBank';

const ROOT = path.resolve(import.meta.dirname, '..');

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

function loadLevels(file: string): Level[] {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/levels', file), 'utf8')).levels;
}

function main(): void {
  const easy = loadLevels('easy.json');
  const hard = loadLevels('hard.json');
  const intro = loadLevels('intro.json');

  // =========================================================================
  console.log('\n[1] 错误数字不写入盘面（§5.3 核心约束）');
  {
    const lv = easy[0];
    const b = new BoardModel(lv, { hearts: 0 });
    // 找一个空格，找一个不等于正确答案的数字
    const sol = lv.solution.split('').map(Number);
    let emptyIdx = -1;
    for (let i = 0; i < sol.length; i++) {
      if (lv.puzzle[i] === '0') {
        emptyIdx = i;
        break;
      }
    }
    const wrongVal = (sol[emptyIdx] % 9) + 1; // 保证 != sol[emptyIdx]
    const res = b.input(emptyIdx, wrongVal, false);
    check('返回 wrong', res.kind === 'wrong');
    check('盘面仍为空', b.valueAt(emptyIdx) === 0, `实际 ${b.valueAt(emptyIdx)}`);
    check('该格被标记闪烁', b.flashingCell() !== -1);
    check('闪烁期间锁定', b.isLocked(emptyIdx) === true);

    // 锁定期间再点同一个数应被忽略（§5.3 防连点）
    const res2 = b.input(emptyIdx, wrongVal, false);
    check('锁定期间输入被忽略', res2.kind === 'ignored');

    // 正确数字可写入
    const res3 = b.input(emptyIdx, sol[emptyIdx], false);
    check('正确数字返回 correct', res3.kind === 'correct');
    check('盘面已写入', b.valueAt(emptyIdx) === sol[emptyIdx]);
  }

  // =========================================================================
  console.log('\n[2] 红心扣减与撤销不退还（§5.4）');
  {
    const lv = hard[0];
    const b = new BoardModel(lv, { hearts: 3 });
    const sol = lv.solution.split('').map(Number);
    let emptyIdx = -1;
    for (let i = 0; i < sol.length; i++) {
      if (lv.puzzle[i] === '0') {
        emptyIdx = i;
        break;
      }
    }
    check('初始 3 心', b.hearts === 3);
    check('HARD 启用红心', b.heartsEnabled === true);

    const wrongVal = (sol[emptyIdx] % 9) + 1;
    const r1 = b.input(emptyIdx, wrongVal, false);
    check('扣 1 心后剩 2', b.hearts === 2 && r1.kind === 'wrong');

    // 撤销：填错不产生历史记录，所以撤销应无可撤销
    check('填错不产生撤销记录', b.canUndo === false, '（否则可无限试错）');

    // 填对 → 产生记录
    b.input(emptyIdx, sol[emptyIdx], false);
    check('填对后可撤销', b.canUndo === true);
    b.undo();
    check('撤销后盘面回空', b.valueAt(emptyIdx) === 0);
    check('撤销后红心仍为 2（不退还）', b.hearts === 2, `实际 ${b.hearts}`);
  }

  // =========================================================================
  console.log('\n[3] 题面格不可修改');
  {
    const lv = easy[0];
    const b = new BoardModel(lv, { hearts: 0 });
    let givenIdx = -1;
    for (let i = 0; i < lv.puzzle.length; i++) {
      if (lv.puzzle[i] !== '0') {
        givenIdx = i;
        break;
      }
    }
    const before = b.valueAt(givenIdx);
    const r = b.input(givenIdx, 9, false);
    check('题面格输入被忽略', r.kind === 'ignored');
    check('题面格值未变', b.valueAt(givenIdx) === before);
    check('题面格不可擦除', b.erase(givenIdx) === false);
  }

  // =========================================================================
  console.log('\n[4] 笔记：不参与通关、可撤销、自动清理');
  {
    const lv = easy[0];
    const b = new BoardModel(lv, { hearts: 0 });
    const sol = lv.solution.split('').map(Number);
    const empties: number[] = [];
    for (let i = 0; i < lv.puzzle.length; i++) if (lv.puzzle[i] === '0') empties.push(i);

    const idx = empties[0];
    const r1 = b.input(idx, 5, true);
    check('笔记模式返回 note', r1.kind === 'note');
    check('笔记已记录', b.notesAt(idx).includes(5));
    check('笔记不写入盘面', b.valueAt(idx) === 0);

    // 再点一次 = 取消
    const r2 = b.input(idx, 5, true);
    check('重复点击取消笔记', r2.kind === 'note' && !b.notesAt(idx).includes(5));

    // 自动清理：在同行另一格填入该数字，本格候选应被清掉
    b.input(idx, 7, true); // 加个 7
    check('已加候选 7', b.notesAt(idx).includes(7));

    // 找同行另一个空格，填入 7（若 7 是它的正确答案）
    const n = b.n;
    const row = Math.floor(idx / n);
    let peerFilled = false;
    for (const e of empties) {
      if (Math.floor(e / n) === row && e !== idx && sol[e] === 7) {
        b.input(e, 7, false);
        peerFilled = true;
        break;
      }
    }
    if (peerFilled) {
      check('同行填入 7 后，本格候选 7 被自动清除', !b.notesAt(idx).includes(7));
    } else {
      console.log('  - 跳过（本行无合适的 7 可填）');
    }
  }

  // =========================================================================
  console.log('\n[5] remainingCount 精确性（§5.6 键盘角标）');
  {
    const lv = easy[0];
    const b = new BoardModel(lv, { hearts: 0 });
    // 初始：统计题面里每个数字出现次数
    const counts = new Array(10).fill(0);
    for (const ch of lv.puzzle) {
      const v = Number(ch);
      if (v > 0) counts[v]++;
    }
    let ok = true;
    for (let v = 1; v <= 9; v++) {
      if (b.remainingCount(v) !== 9 - counts[v]) {
        ok = false;
        console.error(`    数字 ${v}: 期望 ${9 - counts[v]}，实际 ${b.remainingCount(v)}`);
      }
    }
    check('初始剩余数全部正确', ok);

    // 填错不改变 remainingCount
    const sol = lv.solution.split('').map(Number);
    let emptyIdx = -1;
    for (let i = 0; i < sol.length; i++) if (lv.puzzle[i] === '0') { emptyIdx = i; break; }
    const before = b.remainingCount(sol[emptyIdx]);
    b.input(emptyIdx, (sol[emptyIdx] % 9) + 1, false);
    check('填错后剩余数不变', b.remainingCount(sol[emptyIdx]) === before);

    // 填对减 1
    b.input(emptyIdx, sol[emptyIdx], false);
    check('填对后剩余数减 1', b.remainingCount(sol[emptyIdx]) === before - 1);
  }

  // =========================================================================
  console.log('\n[6] 完整通关流程（用 solution 全填）');
  {
    const lv = intro[0]; // 4×4，最小，跑得快
    const b = new BoardModel(lv, { hearts: 0 });
    const sol = lv.solution.split('').map(Number);
    let guard = 0;
    for (let i = 0; i < sol.length; i++) {
      if (lv.puzzle[i] !== '0') continue;
      b.input(i, sol[i], false);
      if (++guard > 200) break;
    }
    check('盘面填满', b.isFull === true);
    check('isSolved 为真', b.isSolved === true);
  }

  // =========================================================================
  console.log('\n[7] 存档往返（序列化 → 恢复）');
  {
    const lv = easy[0];
    const b1 = new BoardModel(lv, { hearts: 0 });
    const sol = lv.solution.split('').map(Number);
    let filled = 0;
    for (let i = 0; i < sol.length && filled < 5; i++) {
      if (lv.puzzle[i] === '0') {
        b1.input(i, sol[i], false);
        filled++;
      }
    }
    const snap = b1.toSnapshotBase();
    const b2 = new BoardModel(lv, { hearts: 0 });
    b2.restore({ ...snap, elapsedSeconds: 0 });

    let same = true;
    for (let i = 0; i < sol.length; i++) {
      if (b1.valueAt(i) !== b2.valueAt(i)) {
        same = false;
        break;
      }
    }
    check('恢复后盘面一致', same);
    check('恢复后历史清空', b2.canUndo === false);
  }

  // =========================================================================
  console.log('\n[8] 6×6 笔记网格布局（2 行 3 列）');
  {
    const lv6 = intro.find((l) => l.size === 6);
    if (lv6) {
      const b = new BoardModel(lv6, { hearts: 0 });
      let idx = -1;
      for (let i = 0; i < lv6.puzzle.length; i++) if (lv6.puzzle[i] === '0') { idx = i; break; }
      b.input(idx, 5, true);
      b.input(idx, 6, true);
      const notes = b.notesAt(idx);
      check('6 阶笔记可存 5 和 6', notes.includes(5) && notes.includes(6), `实际 ${notes.join(',')}`);
      check('6 阶笔记不越界（≤ 6）', notes.every((v) => v >= 1 && v <= 6));
    } else {
      console.log('  - 跳过（题库无 6 阶）');
    }
  }

  // =========================================================================
  console.log('\n[9] 免费提示：新局重置、残局保留（§9.2）');
  {
    const lv = intro[0];
    const b = new BoardModel(lv, { hearts: 0 });
    check('新局默认有免费提示', b.freeHintUsed === false);
    b.freeHintUsed = true;
    const snap = { ...b.toSnapshotBase(), elapsedSeconds: 0 };
    check('存档记录了免费提示已用', snap.freeHintUsed === true);
    const restored = new BoardModel(lv, { hearts: 0 });
    restored.restore(snap);
    check('恢复残局后免费提示仍为已用', restored.freeHintUsed === true);
  }

  console.log('');
  if (failures > 0) {
    console.error(`❌ BoardModel 规则校验失败：${failures} 项\n`);
    process.exit(1);
  }
  console.log('✅ BoardModel 规则校验全部通过\n');
}

main();
