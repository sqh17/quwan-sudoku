/**
 * 棋盘状态机 —— 对齐规格书 §5.3 ~ §5.7
 *
 * 这个文件是玩法规则的唯一权威来源，UI 层不做任何规则判断。
 * 分层理由：规则要能被单测和回归脚本直接跑，不能绑死在 Canvas 上。
 *
 * 关键约束（违反会破坏玩法自洽性）：
 *  1. 错误数字**会写入盘面并常驻标红**（§5.3 修订）。玩家必须看得见自己填错了什么，
 *     擦除/撤销才有对象可用；否则「填错即消失」会让擦除按钮形同虚设。
 *     → 由此 remainingCount / 候选笔记需要跳过错误格，见 isWrongCell 的调用方。
 *  2. 撤销**不退还红心**（§5.4）。错误输入现在也进 history，撤销能退掉它，但红心不退。
 *  3. 笔记不参与通关判定（§5.5）。
 */

import type { Level } from '../managers/LevelBank';
import { toCells } from '../managers/LevelBank';
import type { HintStep } from './solver/types';
import type { SolverState } from './solver/types';
import { createState, place as solverPlace, recomputeCandidates } from './solver/humanSolver';
import { getGeometry } from './solver/geometry';

/** 撤销栈条目（§5.4） */
export interface HistoryEntry {
  type: 'place' | 'erase' | 'note-add' | 'note-remove' | 'hint-place';
  r: number;
  c: number;
  /** 之前的值，0 = 空 */
  prevValue: number;
  /** 之前的候选数（排序后的值列表，不是位掩码） */
  prevNotes: number[];
}

/** 一次输入的结果，UI 据此决定音效/震动/动画 */
export type InputResult =
  | { kind: 'ignored' }                          // 格子为空 / 题面格 / 闪烁锁定期 / 已置灰
  | { kind: 'correct'; value: number; filled: boolean; unitsCompleted: number }
  | { kind: 'wrong'; heartsLeft: number; needRevive: boolean }
  | { kind: 'note'; added: boolean };

const MAX_HISTORY = 300;
const WRONG_FLASH_MS = 600;

export class BoardModel {
  readonly level: Level;
  readonly n: number;
  readonly boxH: number;
  readonly boxW: number;

  /** 初始题面，0 = 空。永不改变，用于渲染字重与颜色 */
  readonly givens: Int8Array;
  /** 初始解，用于即时校验 */
  readonly solution: Int8Array;
  /** 玩家当前盘面（含题面与已填正确数字），0 = 空 */
  readonly grid: Int8Array;
  /** 每格候选笔记位掩码，bit(v-1) */
  readonly notes: Int16Array;

  hearts: number;
  /** 免费提示是否已用（§5.4：不返还） */
  freeHintUsed = false;

  private history: HistoryEntry[] = [];
  /** 正在闪烁的错误格索引，-1 表示无；到 flashUntil 自动解除（§5.3 防连点） */
  private wrongIdx = -1;
  private flashUntil = 0;

  /** 是否启用红心（仅 MEDIUM / HARD，§5.3） */
  readonly heartsEnabled: boolean;

  constructor(level: Level, opts: { hearts: number }) {
    this.level = level;
    this.n = level.size;
    const geo = getGeometry(level.size);
    this.boxH = geo.boxH;
    this.boxW = geo.boxW;

    this.givens = new Int8Array(toCells(level.puzzle));
    this.solution = new Int8Array(toCells(level.solution));
    this.grid = new Int8Array(this.givens);
    this.notes = new Int16Array(this.n * this.n);

    this.hearts = opts.hearts;
    this.heartsEnabled = opts.hearts > 0;
  }

  /** 从存档恢复 */
  restore(snapshot: {
    currentGrid: number[];
    notesGrid: number[][];
    heartsLeft: number;
    freeHintUsed?: boolean;
  }): void {
    const n2 = this.n * this.n;
    for (let i = 0; i < n2; i++) {
      const v = snapshot.currentGrid[i] ?? 0;
      // 题面格强制回填，防存档被篡改后覆盖初始数字
      this.grid[i] = this.givens[i] || v;
      let mask = 0;
      const list = snapshot.notesGrid[i] ?? [];
      for (const x of list) if (x >= 1 && x <= this.n) mask |= 1 << (x - 1);
      this.notes[i] = mask;
    }
    this.hearts = snapshot.heartsLeft;
    this.freeHintUsed = snapshot.freeHintUsed ?? false;
    this.history = [];
  }

  // -------------------------------------------------------------------------
  // 查询
  // -------------------------------------------------------------------------
  isGiven(idx: number): boolean {
    return this.givens[idx] !== 0;
  }

  valueAt(idx: number): number {
    return this.grid[idx];
  }

  notesAt(idx: number): number[] {
    const mask = this.notes[idx];
    const out: number[] = [];
    for (let v = 1; v <= this.n; v++) if (mask & (1 << (v - 1))) out.push(v);
    return out;
  }

  /** 某数字在盘面上还剩几个没填（§5.6 键盘角标） */
  remainingCount(v: number): number {
    let count = 0;
    for (let i = 0; i < this.grid.length; i++) {
      // 错误格不算「已填」：否则键盘上的剩余计数会被填错的数字吃掉
      if (this.grid[i] === v && !this.isWrongCell(i)) count++;
    }
    return this.n - count;
  }

  /** 是否所有格非空 */
  get isFull(): boolean {
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === 0) return false;
    return true;
  }

  /** 全盘比对（§5.7 防御性校验） */
  get isSolved(): boolean {
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] !== this.solution[i]) return false;
    return true;
  }

  /** 该格当前是否处于错误闪烁锁定（§5.3 防连点） */
  isLocked(idx: number, now = Date.now()): boolean {
    return idx === this.wrongIdx && now < this.flashUntil;
  }

  /** 正在闪烁的错误格索引；过期自动清理 */
  flashingCell(now = Date.now()): number {
    if (this.wrongIdx >= 0 && now >= this.flashUntil) this.wrongIdx = -1;
    return this.wrongIdx;
  }

  /**
   * 该格是否填了错误数字（非题面格、已填、且与答案不符）。
   *
   * 错误数字会写进盘面并常驻标红，所以这个判断要覆盖**所有**历史错误格，
   * 而不只是刚闪的那一格——否则玩家改填别的格子后，之前的错误就看不见了。
   */
  isWrongCell(idx: number): boolean {
    if (idx < 0 || idx >= this.grid.length) return false;
    const v = this.grid[idx];
    if (v === 0) return false;
    if (this.isGiven(idx)) return false;
    return v !== this.solution[idx];
  }

  /** 当前盘面上所有错误格（供渲染与提示判断） */
  wrongCells(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.grid.length; i++) if (this.isWrongCell(i)) out.push(i);
    return out;
  }

  // -------------------------------------------------------------------------
  // 输入
  // -------------------------------------------------------------------------
  /**
   * 填入一个数字（§5.3）。
   *
   * @param idx 目标格
   * @param v   1..n
   * @param noteMode 是否笔记模式
   */
  input(idx: number, v: number, noteMode: boolean): InputResult {
    if (idx < 0 || idx >= this.grid.length) return { kind: 'ignored' };
    if (this.isGiven(idx)) return { kind: 'ignored' };
    if (v < 1 || v > this.n) return { kind: 'ignored' };

    // §5.3「防连点」的锁只针对**继续填错**：连点同一个错误数字会瞬间扣光红心。
    // 但填对必须放行 —— 玩家看到红色闪烁后立刻改填正确数字是很自然的行为，
    // 若把正确输入也挡住，等于强制玩家等 600ms，手感很差。
    // 所以正确性判断放在锁之前。
    const isCorrect = v === this.solution[idx];

    // 已填格默认不可覆盖，但**错误格例外**：
    // 错误数字现在会留在盘面上，若不允许直接改填，玩家必须先擦除再输入，
    // 白白多一步。允许覆盖既符合直觉，也让提示能修正错误格。
    if (this.grid[idx] !== 0 && !this.isWrongCell(idx)) return { kind: 'ignored' };

    // 笔记只加在空格上：已填格（含错误格）在笔记模式下不做任何事，
    // 否则会出现「格子有数字又有候选」的错乱状态。
    if (noteMode) {
      if (this.grid[idx] !== 0) return { kind: 'ignored' };
      return this.toggleNote(idx, v);
    }

    if (!isCorrect && this.isLocked(idx)) return { kind: 'ignored' };

    if (isCorrect) {
      this.history.push({
        type: 'place',
        r: Math.floor(idx / this.n),
        c: idx % this.n,
        // 记录真实的前值：可能覆盖的是一个错误数字，撤销要能退回去
        prevValue: this.grid[idx],
        prevNotes: this.notesAt(idx),
      });
      this.trimHistory();

      this.grid[idx] = v;
      this.notes[idx] = 0;
      // 填对时立即解除闪烁，避免红底残留在已填格上
      if (this.wrongIdx === idx) this.wrongIdx = -1;
      // 自动清除同行/列/宫的该候选（§5.5）
      this.clearPeerNotes(idx, v);

      const unitsCompleted = this.countCompletedUnits(idx);
      return { kind: 'correct', value: v, filled: this.isFull, unitsCompleted };
    }

    // 错误：写入盘面并标红。
    //
    // 原来这里只置 wrongIdx + 闪 600ms，数字不落盘。结果是：
    //   · 玩家看不清自己到底填了什么，只能看到一片红闪；
    //   · 擦除按钮没有对象可擦（格子本来就是空的）；
    //   · 错误输入也不进 history，撤销同样退不掉。
    // 现在按普通填数落盘并记入 history，只是额外标记为错误格，
    // 擦除 / 撤销都能正常把它改掉。红心照扣（§5.4 撤销不退还）。
    this.history.push({
      type: 'place',
      r: Math.floor(idx / this.n),
      c: idx % this.n,
      prevValue: this.grid[idx],
      prevNotes: this.notesAt(idx),
    });
    this.trimHistory();

    this.grid[idx] = v;
    this.notes[idx] = 0;
    this.wrongIdx = idx;
    this.flashUntil = Date.now() + WRONG_FLASH_MS;
    if (this.heartsEnabled) {
      this.hearts = Math.max(0, this.hearts - 1);
      return { kind: 'wrong', heartsLeft: this.hearts, needRevive: this.hearts === 0 };
    }
    return { kind: 'wrong', heartsLeft: -1, needRevive: false };
  }

  /** 笔记开关 */
  private toggleNote(idx: number, v: number): InputResult {
    const bit = 1 << (v - 1);
    const before = this.notesAt(idx);
    const has = (this.notes[idx] & bit) !== 0;
    this.history.push({
      type: has ? 'note-remove' : 'note-add',
      r: Math.floor(idx / this.n),
      c: idx % this.n,
      prevValue: 0,
      prevNotes: before,
    });
    this.trimHistory();

    if (has) this.notes[idx] &= ~bit;
    else this.notes[idx] |= bit;
    return { kind: 'note', added: !has };
  }

  /** 擦除：只擦玩家填入的格（题面格不可擦） */
  erase(idx: number): boolean {
    if (idx < 0 || idx >= this.grid.length) return false;
    if (this.isGiven(idx)) return false;
    const prevValue = this.grid[idx];
    const prevNotes = this.notesAt(idx);
    if (prevValue === 0 && prevNotes.length === 0) return false;

    this.history.push({
      type: 'erase',
      r: Math.floor(idx / this.n),
      c: idx % this.n,
      prevValue,
      prevNotes,
    });
    this.trimHistory();

    this.grid[idx] = 0;
    this.notes[idx] = 0;
    // 擦掉后错误态一并解除：否则红闪会残留在空格上，
    // 防连点锁也会继续挡着玩家重新输入（明明已经擦干净了）。
    if (this.wrongIdx === idx) this.wrongIdx = -1;
    return true;
  }

  // -------------------------------------------------------------------------
  // 撤销（§5.4）
  // -------------------------------------------------------------------------
  get canUndo(): boolean {
    return this.history.length > 0;
  }

  /** 撤销一步；返回被撤销的格子索引，-1 表示无可撤销 */
  undo(): number {
    const e = this.history.pop();
    if (!e) return -1;
    const idx = e.r * this.n + e.c;
    this.grid[idx] = e.prevValue;
    let mask = 0;
    for (const v of e.prevNotes) mask |= 1 << (v - 1);
    this.notes[idx] = mask;
    // 撤销后清除闪烁态，避免视觉残留
    if (this.wrongIdx === idx) this.wrongIdx = -1;
    return idx;
  }

  // -------------------------------------------------------------------------
  // 提示（§7.2 Level 5 的特殊处理）
  // -------------------------------------------------------------------------
  /**
   * 应用一步提示。
   *
   * L1-L4：直接填数（记为 hint-place，可撤销，但 freeHintUsed 不返还）
   * L5：仅排除候选 —— 同步清理笔记，然后由调用方重新跑 solveStep
   *
   * @returns 若填了数则返回格子索引，否则 -1
   */
  applyHint(step: HintStep): number {
    if (step.targetCell && step.targetValue !== undefined) {
      const idx = step.targetCell.r * this.n + step.targetCell.c;
      // 错误格允许被提示覆盖：它本来就是错的，直接改对比拒绝更合理
      if (this.grid[idx] !== 0 && !this.isWrongCell(idx)) return -1;
      this.history.push({
        type: 'hint-place',
        r: step.targetCell.r,
        c: step.targetCell.c,
        prevValue: 0,
        prevNotes: this.notesAt(idx),
      });
      this.trimHistory();
      this.grid[idx] = step.targetValue;
      this.notes[idx] = 0;
      this.clearPeerNotes(idx, step.targetValue);
      return idx;
    }
    // L5：排除候选，同步到笔记
    for (const e of step.eliminatedCells) {
      const idx = e.r * this.n + e.c;
      this.notes[idx] &= ~(1 << (e.val - 1));
    }
    return -1;
  }

  // -------------------------------------------------------------------------
  // 求解器对接
  // -------------------------------------------------------------------------
  /** 导出当前盘面给求解器 */
  toSolverState(): SolverState {
    // 错误格不能进求解器：盘面自相矛盾时候选集会乱，提示要么算不出来、要么给出错结论。
    // 这里把它们当空格，提示就能继续按「假设前面都对」给出正确推导。
    const cells = this.grid.slice();
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== 0 && cells[i] !== this.solution[i]) cells[i] = 0;
    }
    const st = createState(cells);
    // 求解器只看盘面，不看笔记；这里保证候选集与当前盘面一致
    recomputeCandidates(st);
    return st;
  }

  /** 把求解器算出的数落回盘面（供 L5 链式提示用） */
  applySolverPlacement(idx: number, v: number): void {
    solverPlace(this.toSolverState(), idx, v);
  }

  // -------------------------------------------------------------------------
  // 存档序列化（§4.2）
  // -------------------------------------------------------------------------
  toSnapshotBase(): {
    currentGrid: number[];
    notesGrid: number[][];
    elapsedSeconds: number;
    heartsLeft: number;
    freeHintUsed: boolean;
    savedAt: number;
  } {
    const n2 = this.n * this.n;
    const currentGrid = new Array<number>(n2);
    const notesGrid = new Array<number[]>(n2);
    for (let i = 0; i < n2; i++) {
      currentGrid[i] = this.grid[i];
      notesGrid[i] = this.notesAt(i);
    }
    return {
      currentGrid,
      notesGrid,
      elapsedSeconds: 0, // 由调用方（PlayScene）填入
      heartsLeft: this.hearts,
      freeHintUsed: this.freeHintUsed,
      savedAt: Date.now(),
    };
  }

  // -------------------------------------------------------------------------
  // 内部
  // -------------------------------------------------------------------------
  private trimHistory(): void {
    if (this.history.length > MAX_HISTORY) {
      this.history.splice(0, this.history.length - MAX_HISTORY);
    }
  }

  /** 清除同行/列/宫该数字的候选笔记 */
  private clearPeerNotes(idx: number, v: number): void {
    const geo = getGeometry(this.n);
    const bit = 1 << (v - 1);
    for (const p of geo.peers[idx]) {
      this.notes[p] &= ~bit;
    }
  }

  /**
   * 统计本次落子让多少个单元（行/列/宫）填满。
   * 用于 §5.3 的「填满某行/列/宫」特效判定。
   */
  private countCompletedUnits(idx: number): number {
    const geo = getGeometry(this.n);
    const r = Math.floor(idx / this.n);
    const c = idx % this.n;
    const box = geo.boxOf[idx];
    let done = 0;
    const units = [geo.units[r], geo.units[this.n + c], geo.units[this.n * 2 + box]];
    for (const u of units) {
      let full = true;
      for (const p of u) {
        // 必须「填对」才算完成：错误数字同样非空，但那一行/列/宫其实没做完
        if (this.grid[p] === 0 || this.grid[p] !== this.solution[p]) {
          full = false;
          break;
        }
      }
      if (full) done++;
    }
    return done;
  }
}
