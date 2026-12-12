/**
 * 首局三步操作教学。
 *
 * 只负责引导状态、遮挡层和提示条；选格与落子仍由 PlayScene 执行，
 * 避免 UI 组件绕过 BoardModel 的规则。
 */

import type { BoardModel } from '../core/BoardModel';
import type { KeyHit } from './BoardRenderer';
import type { Theme } from './theme';
import type { Layout } from '../utils/layout';
import {
  dim,
  drawText,
  fillRect,
  fillRoundRect,
  line,
  strokeRoundRect,
} from './draw';
import { drawCard, withAlpha } from './components';
import { FONT } from '../utils/layout';

export type TutorialKind = 'unique' | 'exclusion';
export type TutorialStep =
  | 'OFF'
  | 'SELECT_CELL'
  | 'READ_RULE'
  | 'EXCLUSION_PICK_DIGIT'
  | 'EXCLUSION_READ_UNIT'
  | 'TAP_CELL'
  | 'TAP_NUMBER';
type TutorialUnit = 'row' | 'col' | 'box';

interface TutorialTarget {
  index: number;
  row: number;
  col: number;
  value: number;
  unit: TutorialUnit;
  unitLabel: string;
  presentValues: number[];
  eliminatedCells: number[];
  blockerCells: number[];
}

export type TutorialAction =
  | { kind: 'selected'; index: number }
  | { kind: 'advance' }
  | { kind: 'fill'; index: number; value: number }
  | { kind: 'skip' }
  | { kind: 'prompt'; message: string };

export class TutorialGuide {
  private step: TutorialStep = 'OFF';
  private kind: TutorialKind | null = null;
  private target: TutorialTarget | null = null;
  private panelRect = { x: 0, y: 0, w: 0, h: 0 };
  private skipRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(board: BoardModel | null, kind: TutorialKind | null) {
    if (!board || !kind) return;
    this.kind = kind;
    this.target = kind === 'unique' ? this.findUniqueTarget(board) : this.findExclusionTarget(board);
    if (!this.target) {
      this.kind = null;
      return;
    }
    this.step = kind === 'unique' ? 'SELECT_CELL' : 'EXCLUSION_PICK_DIGIT';
  }

  get active(): boolean {
    return this.step !== 'OFF' && this.target !== null;
  }

  get currentStep(): TutorialStep {
    return this.step;
  }

  get currentKind(): TutorialKind | null {
    return this.kind;
  }

  get targetIndex(): number {
    return this.target?.index ?? -1;
  }

  get targetValue(): number {
    return this.target?.value ?? 0;
  }

  complete(): number {
    const value = this.target?.value ?? 0;
    this.step = 'OFF';
    this.target = null;
    return value;
  }

  touch(
    x: number,
    y: number,
    layout: Layout,
    keyHits: KeyHit[]
  ): TutorialAction {
    const target = this.target;
    if (!target || this.step === 'OFF') {
      return { kind: 'prompt', message: '' };
    }
    if (this.hit(x, y, this.skipRect)) return { kind: 'skip' };

    const { x: bx, y: by, cellSize } = layout.board;
    const targetRect = {
      x: bx + target.col * cellSize,
      y: by + target.row * cellSize,
      w: cellSize,
      h: cellSize,
    };

    if (this.step === 'SELECT_CELL') {
      if (!this.hit(x, y, targetRect)) {
        return { kind: 'prompt', message: '先点亮起来的格子' };
      }
      this.step = 'READ_RULE';
      return { kind: 'selected', index: target.index };
    }

    if (this.step === 'READ_RULE') {
      if (!this.hit(x, y, this.panelRect)) {
        return { kind: 'prompt', message: '点下方提示条继续' };
      }
      this.step = 'TAP_NUMBER';
      return { kind: 'advance' };
    }

    if (this.step === 'EXCLUSION_PICK_DIGIT') {
      const key = keyHits.find((item) => this.hit(x, y, item.rect));
      if (!key || key.value !== target.value) {
        return { kind: 'prompt', message: `先点数字 ${target.value}` };
      }
      this.step = 'EXCLUSION_READ_UNIT';
      return { kind: 'advance' };
    }

    if (this.step === 'EXCLUSION_READ_UNIT') {
      if (!this.hit(x, y, this.panelRect)) {
        return { kind: 'prompt', message: '点下方提示条继续' };
      }
      this.step = 'TAP_CELL';
      return { kind: 'advance' };
    }

    if (this.step === 'TAP_CELL') {
      if (!this.hit(x, y, targetRect)) {
        return { kind: 'prompt', message: '点唯一剩下的格子' };
      }
      this.step = 'TAP_NUMBER';
      return { kind: 'selected', index: target.index };
    }

    const key = keyHits.find((item) => this.hit(x, y, item.rect));
    if (!key || key.value !== target.value) {
      return { kind: 'prompt', message: `先点数字 ${target.value}` };
    }
    return { kind: 'fill', index: target.index, value: target.value };
  }

  draw(
    ctx: CanvasRenderingContext2D,
    layout: Layout,
    theme: Theme,
    keyHits: KeyHit[]
  ): void {
    const target = this.target;
    if (!target || this.step === 'OFF') return;

    const { x, y, cellSize } = layout.board;
    const targetRect = {
      x: x + target.col * cellSize,
      y: y + target.row * cellSize,
      w: cellSize,
      h: cellSize,
    };
    const unitRect = this.unitRect(layout, target);

    if (this.step === 'SELECT_CELL' || this.step === 'TAP_CELL') {
      this.dimOutside(ctx, layout.screenW, layout.screenH, targetRect, 0.62);
      fillRect(
        ctx,
        targetRect.x,
        targetRect.y,
        targetRect.w,
        targetRect.h,
        withAlpha(theme.sel, 0.22)
      );
      strokeRoundRect(
        ctx,
        targetRect.x + 2,
        targetRect.y + 2,
        targetRect.w - 4,
        targetRect.h - 4,
        3,
        theme.sel,
        3
      );
    } else if (this.step === 'READ_RULE') {
      this.dimOutside(ctx, layout.screenW, layout.screenH, unitRect, 0.55);
      fillRect(
        ctx,
        unitRect.x,
        unitRect.y,
        unitRect.w,
        unitRect.h,
        withAlpha(theme.textUser, 0.12)
      );
      strokeRoundRect(
        ctx,
        unitRect.x + 1,
        unitRect.y + 1,
        unitRect.w - 2,
        unitRect.h - 2,
        3,
        theme.sel,
        2
      );
      strokeRoundRect(
        ctx,
        targetRect.x + 2,
        targetRect.y + 2,
        targetRect.w - 4,
        targetRect.h - 4,
        3,
        theme.sel,
        3
      );
    } else if (this.step === 'EXCLUSION_PICK_DIGIT') {
      dim(ctx, layout.screenW, layout.screenH, 0.55);
      const key = keyHits.find((item) => item.value === target.value);
      if (key) {
        fillRoundRect(
          ctx,
          key.rect.x,
          key.rect.y,
          key.rect.w,
          key.rect.h,
          9,
          withAlpha(theme.sel, 0.2)
        );
        strokeRoundRect(
          ctx,
          key.rect.x + 1,
          key.rect.y + 1,
          key.rect.w - 2,
          key.rect.h - 2,
          9,
          theme.sel,
          3
        );
      }
    } else if (this.step === 'EXCLUSION_READ_UNIT') {
      dim(ctx, layout.screenW, layout.screenH, 0.3);
      fillRect(
        ctx,
        unitRect.x,
        unitRect.y,
        unitRect.w,
        unitRect.h,
        withAlpha(theme.sel, 0.1)
      );
      strokeRoundRect(
        ctx,
        unitRect.x + 1,
        unitRect.y + 1,
        unitRect.w - 2,
        unitRect.h - 2,
        3,
        theme.sel,
        2
      );
      this.drawExclusionMarks(ctx, layout, theme, target);
    } else if (this.step === 'TAP_NUMBER') {
      strokeRoundRect(
        ctx,
        targetRect.x + 2,
        targetRect.y + 2,
        targetRect.w - 4,
        targetRect.h - 4,
        3,
        theme.sel,
        3
      );
      const key = keyHits.find((item) => item.value === target.value);
      if (key) {
        fillRoundRect(
          ctx,
          key.rect.x,
          key.rect.y,
          key.rect.w,
          key.rect.h,
          9,
          withAlpha(theme.sel, 0.16)
        );
        strokeRoundRect(
          ctx,
          key.rect.x + 1,
          key.rect.y + 1,
          key.rect.w - 2,
          key.rect.h - 2,
          9,
          theme.sel,
          2
        );
      }
    }

    this.drawCoach(ctx, layout, theme, target);
  }

  private findUniqueTarget(board: BoardModel): TutorialTarget | null {
    const n = board.n;
    for (let index = 0; index < board.grid.length; index++) {
      if (board.valueAt(index) !== 0) continue;
      const row = Math.floor(index / n);
      const col = index % n;
      const boxR = Math.floor(row / board.boxH) * board.boxH;
      const boxC = Math.floor(col / board.boxW) * board.boxW;
      const units: Array<{
        type: TutorialUnit;
        label: string;
        cells: number[];
      }> = [
        {
          type: 'row',
          label: '这一行',
          cells: Array.from({ length: n }, (_, c) => row * n + c),
        },
        {
          type: 'col',
          label: '这一列',
          cells: Array.from({ length: n }, (_, r) => r * n + col),
        },
        {
          type: 'box',
          label: '这个宫',
          cells: Array.from({ length: board.boxH * board.boxW }, (_, i) => {
            const dr = Math.floor(i / board.boxW);
            const dc = i % board.boxW;
            return (boxR + dr) * n + boxC + dc;
          }),
        },
      ];

      for (const unit of units) {
        const presentValues = unit.cells
          .map((cell) => board.valueAt(cell))
          .filter((value) => value !== 0)
          .sort((a, b) => a - b);
        if (presentValues.length !== n - 1) continue;
        return {
          index,
          row,
          col,
          value: board.solution[index],
          unit: unit.type,
          unitLabel: unit.label,
          presentValues,
          eliminatedCells: [],
          blockerCells: [],
        };
      }
    }
    return null;
  }

  private findExclusionTarget(board: BoardModel): TutorialTarget | null {
    const n = board.n;
    const units: Array<{ type: TutorialUnit; label: string; cells: number[] }> = [];
    for (let r = 0; r < n; r++) {
      units.push({
        type: 'row',
        label: '这一行',
        cells: Array.from({ length: n }, (_, c) => r * n + c),
      });
    }
    for (let c = 0; c < n; c++) {
      units.push({
        type: 'col',
        label: '这一列',
        cells: Array.from({ length: n }, (_, r) => r * n + c),
      });
    }
    for (let br = 0; br < n / board.boxH; br++) {
      for (let bc = 0; bc < n / board.boxW; bc++) {
        units.push({
          type: 'box',
          label: '这个宫',
          cells: Array.from({ length: board.boxH * board.boxW }, (_, i) => {
            const dr = Math.floor(i / board.boxW);
            const dc = i % board.boxW;
            return (br * board.boxH + dr) * n + bc * board.boxW + dc;
          }),
        });
      }
    }

    for (let digit = 1; digit <= n; digit++) {
      for (const unit of units) {
        if (unit.cells.some((cell) => board.valueAt(cell) === digit)) continue;
        const candidates = unit.cells.filter(
          (cell) => board.valueAt(cell) === 0 && !this.blockedForDigit(board, cell, digit)
        );
        if (candidates.length !== 1) continue;

        const index = candidates[0];
        const row = Math.floor(index / n);
        const col = index % n;
        const eliminatedCells = unit.cells.filter(
          (cell) => cell !== index && board.valueAt(cell) === 0
        );
        const blockerCells: number[] = [];
        for (const cell of eliminatedCells) {
          const blocker = this.findDigitBlocker(board, cell, digit);
          if (blocker >= 0 && !blockerCells.includes(blocker)) blockerCells.push(blocker);
        }
        return {
          index,
          row,
          col,
          value: digit,
          unit: unit.type,
          unitLabel: unit.label,
          presentValues: [],
          eliminatedCells,
          blockerCells,
        };
      }
    }
    return null;
  }

  private blockedForDigit(board: BoardModel, index: number, digit: number): boolean {
    return this.findDigitBlocker(board, index, digit) >= 0;
  }

  private findDigitBlocker(board: BoardModel, index: number, digit: number): number {
    const n = board.n;
    const row = Math.floor(index / n);
    const col = index % n;
    const boxR = Math.floor(row / board.boxH) * board.boxH;
    const boxC = Math.floor(col / board.boxW) * board.boxW;
    for (let i = 0; i < board.grid.length; i++) {
      if (i === index || board.valueAt(i) !== digit) continue;
      const r = Math.floor(i / n);
      const c = i % n;
      if (
        r === row ||
        c === col ||
        (r >= boxR && r < boxR + board.boxH && c >= boxC && c < boxC + board.boxW)
      ) {
        return i;
      }
    }
    return -1;
  }

  private drawExclusionMarks(
    ctx: CanvasRenderingContext2D,
    layout: Layout,
    theme: Theme,
    target: TutorialTarget
  ): void {
    const { x, y, cellSize } = layout.board;
    for (const cell of target.eliminatedCells) {
      const r = Math.floor(cell / layout.boardSize);
      const c = cell % layout.boardSize;
      const cx = x + c * cellSize;
      const cy = y + r * cellSize;
      fillRect(ctx, cx, cy, cellSize, cellSize, 'rgba(0,0,0,0.34)');
      line(ctx, cx + 8, cy + 8, cx + cellSize - 8, cy + cellSize - 8, theme.err, 2);
      line(ctx, cx + cellSize - 8, cy + 8, cx + 8, cy + cellSize - 8, theme.err, 2);
    }
    for (const cell of target.blockerCells) {
      const r = Math.floor(cell / layout.boardSize);
      const c = cell % layout.boardSize;
      fillRect(
        ctx,
        x + c * cellSize,
        y + r * cellSize,
        cellSize,
        cellSize,
        withAlpha(theme.err, 0.2)
      );
      strokeRoundRect(
        ctx,
        x + c * cellSize + 2,
        y + r * cellSize + 2,
        cellSize - 4,
        cellSize - 4,
        3,
        theme.err,
        2
      );
    }
  }

  private unitRect(
    layout: Layout,
    target: TutorialTarget
  ): { x: number; y: number; w: number; h: number } {
    const { x, y, cellSize, size } = layout.board;
    const boardSize = layout.boardSize;
    if (target.unit === 'row') {
      return { x, y: y + target.row * cellSize, w: size, h: cellSize };
    }
    if (target.unit === 'col') {
      return { x: x + target.col * cellSize, y, w: cellSize, h: size };
    }
    const boxH = boardSize === 6 ? 2 : boardSize === 4 ? 2 : 3;
    const boxW = boardSize / boxH;
    const boxR = Math.floor(target.row / boxH) * boxH;
    const boxC = Math.floor(target.col / boxW) * boxW;
    return {
      x: x + boxC * cellSize,
      y: y + boxR * cellSize,
      w: boxW * cellSize,
      h: boxH * cellSize,
    };
  }

  private dimOutside(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    rect: { x: number; y: number; w: number; h: number },
    alpha: number
  ): void {
    const color = `rgba(0,0,0,${alpha})`;
    fillRect(ctx, 0, 0, width, rect.y, color);
    fillRect(ctx, 0, rect.y + rect.h, width, height - rect.y - rect.h, color);
    fillRect(ctx, 0, rect.y, rect.x, rect.h, color);
    fillRect(ctx, rect.x + rect.w, rect.y, width - rect.x - rect.w, rect.h, color);
  }

  private drawCoach(
    ctx: CanvasRenderingContext2D,
    layout: Layout,
    theme: Theme,
    target: TutorialTarget
  ): void {
    const x = 16;
    const y = layout.toolbar.y + 4;
    const w = layout.screenW - 32;
    const h = 56;
    this.panelRect = { x, y, w, h };
    drawCard(ctx, this.panelRect, theme, { radius: 12 });

    const exclusion = this.kind === 'exclusion';
    const stepNo =
      this.step === 'SELECT_CELL' || this.step === 'EXCLUSION_PICK_DIGIT'
        ? 1
        : this.step === 'READ_RULE' || this.step === 'EXCLUSION_READ_UNIT'
          ? 2
          : this.step === 'TAP_CELL'
            ? 3
            : exclusion
              ? 4
              : 3;
    const totalSteps = exclusion ? 4 : 3;
    fillRoundRect(ctx, x + 12, y + 17, 38, 22, 11, withAlpha(theme.textUser, 0.13));
    drawText(ctx, `${stepNo}/${totalSteps}`, x + 31, y + 28, {
      size: FONT.xs,
      color: theme.textUser,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });

    let title = '';
    let detail = '';
    if (this.step === 'SELECT_CELL') {
      title = '第 1 步 · 找空格';
      detail = '点一下亮起来的格子';
    } else if (this.step === 'READ_RULE') {
      title = `第 2 步 · 看${target.unitLabel}`;
      detail = `${target.unitLabel}已经有 ${target.presentValues.join('、')}，只缺 ${target.value}`;
    } else if (this.step === 'EXCLUSION_PICK_DIGIT') {
      title = '第 1 步 · 选数字';
      detail = `先点数字 ${target.value}`;
    } else if (this.step === 'EXCLUSION_READ_UNIT') {
      title = '第 2 步 · 用排除法';
      detail = `看${target.unitLabel}：其他空格都被挡住了`;
    } else if (this.step === 'TAP_CELL') {
      title = '第 3 步 · 找唯一位置';
      detail = `只剩这一格能放 ${target.value}，点它`;
    } else {
      title = `第 ${stepNo} 步 · 填数字`;
      detail = `现在点数字 ${target.value}`;
    }

    drawText(ctx, title, x + 60, y + 18, {
      size: FONT.sm,
      color: theme.textGiven,
      weight: 'bold',
      baseline: 'middle',
    });
    drawText(ctx, detail, x + 60, y + 39, {
      size: FONT.xs,
      color: theme.lineBold,
      baseline: 'middle',
      maxWidth: w - 132,
    });

    this.skipRect = { x: x + w - 56, y: y + 6, w: 48, h: 44 };
    drawText(ctx, '跳过', x + w - 14, y + 18, {
      size: FONT.xs,
      color: theme.lineBold,
      align: 'right',
      baseline: 'middle',
    });
    if (this.step === 'READ_RULE' || this.step === 'EXCLUSION_READ_UNIT') {
      drawText(ctx, '点这里继续', x + w - 66, y + 40, {
        size: FONT.xs,
        color: theme.textUser,
        weight: 'bold',
        align: 'right',
        baseline: 'middle',
      });
    }
  }

  private hit(
    x: number,
    y: number,
    rect: { x: number; y: number; w: number; h: number }
  ): boolean {
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  }
}
