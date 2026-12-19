/**
 * 棋盘渲染 —— 对齐规格书 §5.1 / §5.2 / §5.5 / §5.6
 *
 * 绘制顺序（后面的覆盖前面的，顺序不能乱）：
 *   1. 棋盘底色
 *   2. 高亮层：同行列宫（hlRow）→ 同值（hlSame）
 *   3. 选中格底色 + 边框
 *   4. 错误闪烁红底
 *   5. 网格线：细线 → 粗线
 *   6. 数字与笔记
 *
 * 性能说明：9×9 棋盘一次完整重绘约 300 次路径操作，
 * 在脏标记机制下只在状态变化时执行，实测远低于一帧预算。
 */

import type { BoardModel } from '../core/BoardModel';
import type { Theme } from '../ui/theme';
import type { Ctx } from '../ui/draw';
import { drawText, fillRect, fillRoundRect, line, measureText, strokeRoundRect } from '../ui/draw';
import { withAlpha } from '../ui/components';
import { drawIcon, type IconName } from '../ui/icons';
import { FONT, type Layout } from '../utils/layout';

export interface BoardViewState {
  /** 选中格一维索引，-1 表示无 */
  selected: number;
  /** 错误闪烁格索引，-1 表示无（由 BoardModel.flashingCell 提供） */
  flashing: number;
}

/** 高亮集合，每帧重算 */
interface Highlight {
  rows: Set<number>;
  cols: Set<number>;
  boxes: Set<number>;
  sameValue: Set<number>;
  selectedValue: number;
}

function computeHighlight(board: BoardModel, sel: number): Highlight {
  const hl: Highlight = {
    rows: new Set(),
    cols: new Set(),
    boxes: new Set(),
    sameValue: new Set(),
    selectedValue: 0,
  };
  if (sel < 0) return hl;

  const n = board.n;
  const r = Math.floor(sel / n);
  const c = sel % n;
  hl.rows.add(r);
  hl.cols.add(c);

  // 宫：按 boxH × boxW 推导该格所属宫的所有格
  const br = Math.floor(r / board.boxH);
  const bc = Math.floor(c / board.boxW);
  for (let dr = 0; dr < board.boxH; dr++) {
    for (let dc = 0; dc < board.boxW; dc++) {
      hl.boxes.add((br * board.boxH + dr) * n + (bc * board.boxW + dc));
    }
  }

  // 同值高亮（§5.2 规则 3）：选中格为空时不触发
  const v = board.valueAt(sel);
  hl.selectedValue = v;
  if (v !== 0) {
    for (let i = 0; i < board.grid.length; i++) {
      if (board.valueAt(i) === v) hl.sameValue.add(i);
    }
  }
  return hl;
}

/**
 * 绘制棋盘（含格子内容）。
 * @param rect 棋盘在屏幕上的位置与边长
 */
export function drawBoard(
  ctx: Ctx,
  board: BoardModel,
  layout: Layout,
  theme: Theme,
  view: BoardViewState
): void {
  const n = board.n;
  const { x, y, size } = layout.board;
  const cell = size / n;

  // 棋盘外框与轻阴影，让棋盘成为页面的视觉中心
  ctx.save();
  ctx.shadowColor = theme.id === 'dark' ? 'rgba(0,0,0,0.5)' : 'rgba(55,42,24,0.16)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  fillRoundRect(ctx, x - 4, y - 4, size + 8, size + 8, 6, theme.surface);
  ctx.restore();

  const hl = computeHighlight(board, view.selected);

  // ---- 1. 底色 + 2. 高亮 ----
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      let color = theme.cell;
      if (hl.rows.has(r) || hl.cols.has(c) || hl.boxes.has(i)) color = theme.hlRow;
      if (hl.sameValue.has(i)) color = theme.hlSame;
      if (i === view.selected) color = theme.hlRow;
      fillRect(ctx, x + c * cell, y + r * cell, cell + 0.5, cell + 0.5, color);
      if (i === view.selected) {
        fillRect(ctx, x + c * cell, y + r * cell, cell + 0.5, cell + 0.5, withAlpha(theme.textUser, 0.12));
      }
    }
  }

  // ---- 3. 选中格边框 ----
  if (view.selected >= 0) {
    const sr = Math.floor(view.selected / n);
    const sc = view.selected % n;
    strokeRoundRect(ctx, x + sc * cell + 1, y + sr * cell + 1, cell - 2, cell - 2, 2, theme.sel, 2);
  }

  // ---- 4. 错误闪烁 ----
  if (view.flashing >= 0) {
    const fr = Math.floor(view.flashing / n);
    const fc = view.flashing % n;
    ctx.globalAlpha = 0.55;
    fillRect(ctx, x + fc * cell, y + fr * cell, cell, cell, theme.err);
    ctx.globalAlpha = 1;
  }

  // ---- 4.5 错误格常驻标红 ----
  // 填错的数字会留在盘面上（不再自动消失），所以每一格都要标，
  // 而不只是刚闪的那一格；否则玩家改填别处后就看不出哪里错了。
  for (let i = 0; i < n * n; i++) {
    if (!board.isWrongCell(i)) continue;
    const wr = Math.floor(i / n);
    const wc = i % n;
    ctx.globalAlpha = 0.2;
    fillRect(ctx, x + wc * cell, y + wr * cell, cell, cell, theme.err);
    ctx.globalAlpha = 1;
  }

  // ---- 5. 网格线 ----
  // 细线：1px，+0.5 对齐避免跨像素发虚
  for (let i = 1; i < n; i++) {
    const isBoldCol = i % board.boxW === 0;
    const isBoldRow = i % board.boxH === 0;
    if (!isBoldCol) {
      line(ctx, Math.round(x + i * cell) + 0.5, y, Math.round(x + i * cell) + 0.5, y + size, theme.line, 1);
    }
    if (!isBoldRow) {
      line(ctx, x, Math.round(y + i * cell) + 0.5, x + size, Math.round(y + i * cell) + 0.5, theme.line, 1);
    }
  }
  // 粗线：2px，宫分隔
  for (let i = board.boxW; i < n; i += board.boxW) {
    line(ctx, Math.round(x + i * cell), y, Math.round(x + i * cell), y + size, theme.lineBold, 2);
  }
  for (let i = board.boxH; i < n; i += board.boxH) {
    line(ctx, x, Math.round(y + i * cell), x + size, Math.round(y + i * cell), theme.lineBold, 2);
  }
  strokeRoundRect(
    ctx,
    x - 0.5,
    y - 0.5,
    size + 1,
    size + 1,
    4,
    withAlpha(theme.lineBold, 0.82),
    1
  );

  // ---- 6. 数字与笔记 ----
  const digitSize = Math.round(cell * 0.58);
  const noteSize = Math.max(8, Math.round(cell * 0.22));

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const cx = x + c * cell + cell / 2;
      const cy = y + r * cell + cell / 2;
      const v = board.valueAt(i);

      if (v !== 0) {
        const isGiven = board.isGiven(i);
        const isWrong = board.isWrongCell(i);
        drawText(ctx, String(v), cx, cy + 1, {
          size: digitSize,
          color: isGiven ? theme.textGiven : isWrong ? theme.err : theme.textUser,
          weight: isGiven ? 'bold' : 'normal',
          align: 'center',
          baseline: 'middle',
        });
      } else {
        const notes = board.notesAt(i);
        if (notes.length > 0) drawNotes(ctx, notes, board.boxH, board.boxW, x + c * cell, y + r * cell, cell, noteSize, theme);
      }
    }
  }
}

/**
 * 绘制候选笔记 —— 按 §5.5 的迷你网格排布。
 *
 * 9×9 → 3×3；6×6 → 2×3（boxH=2, boxW=3）；4×4 → 2×2
 * 注意 6×6 的宫是 2 行 3 列，所以笔记网格也必须 2 行 3 列，
 * 不能用固定的 3×3 —— 否则 6×6 盘面上笔记会错位。
 */
function drawNotes(
  ctx: Ctx,
  notes: number[],
  boxH: number,
  boxW: number,
  cellX: number,
  cellY: number,
  cellSize: number,
  fontSize: number,
  theme: Theme
): void {
  const cols = boxW;
  const rows = boxH;
  const slotW = cellSize / cols;
  const slotH = cellSize / rows;

  ctx.globalAlpha = 0.65;
  for (const v of notes) {
    // 1-based 值 → 0-based 槽位
    const slot = v - 1;
    const sr = Math.floor(slot / cols);
    const sc = slot % cols;
    // 防御：n 与 rows*cols 不一致时（理论上不会）跳过越界槽位
    if (sr >= rows || sc >= cols) continue;
    drawText(ctx, String(v), cellX + sc * slotW + slotW / 2, cellY + sr * slotH + slotH / 2, {
      size: fontSize,
      color: theme.textUser,
      align: 'center',
      baseline: 'middle',
    });
  }
  ctx.globalAlpha = 1;
}

/**
 * 绘制 HUD —— 计时、红心、难度、返回按钮
 */
export interface HudInfo {
  timeText: string;
  hearts: number;
  heartsEnabled: boolean;
  difficultyLabel: string;
  /** 每日/挑战模式附加说明，如「对手用时 01:18」 */
  subtitle?: string;
  /** 暂停中提示 */
  paused: boolean;
}

export interface HudHitAreas {
  back: { x: number; y: number; w: number; h: number };
  pause: { x: number; y: number; w: number; h: number };
  /** 红心中心 x；供版式校验确认不与计时/暂停重叠 */
  heartCenters: number[];
  /** 计时文字的右对齐 x */
  timerRight: number;
}

type HudRect = { x: number; y: number; w: number; h: number };

/**
 * HUD 右侧元素排布（计时 / 红心 / 暂停）。
 *
 * 原先红心中心是 `screenW - 78 + i*20`（最右 screenW-38），
 * 暂停图标中心是 `screenW - 30`，只差 8px，而图标本身宽 16~18px，
 * 第三个红心和暂停键几乎叠成一个图形。这里从暂停键反推，逐个留出间隙。
 */
export function hudRightSlots(
  screenW: number,
  heartsEnabled: boolean
): { pause: HudRect; heartCenters: number[]; timerRight: number } {
  const pause = { x: screenW - 52, y: 0, w: 44, h: 44 };
  if (!heartsEnabled) {
    return { pause, heartCenters: [], timerRight: screenW - 60 };
  }
  // 红心图标宽 16，最右一颗与暂停键矩形之间留 10px
  const rightmostHeart = pause.x - 10 - 8;
  const heartCenters = [0, 1, 2].map((i) => rightmostHeart - (2 - i) * 20);
  // 计时文字右对齐位置：离最左一颗红心再留 8px
  const timerRight = heartCenters[0] - 8 - 8;
  return { pause, heartCenters, timerRight };
}

export function drawHud(
  ctx: Ctx,
  layout: Layout,
  theme: Theme,
  info: HudInfo
): HudHitAreas {
  const { screenW, safeTop } = layout;
  const y = safeTop;
  const h = 56;
  const cy = y + h / 2;
  fillRect(ctx, 0, y, screenW, h, withAlpha(theme.surface, theme.id === 'dark' ? 0.56 : 0.46));
  line(ctx, 0, y + h - 0.5, screenW, y + h - 0.5, withAlpha(theme.lineBold, 0.12), 1);

  // 返回：视觉做成 40×40 圆角块，让「更大的热区」在视觉上也看得出来。
  // 只放大热区、视觉还是一个细箭头的话，玩家不会觉得它变好点了。
  const backBtn = { x: 6, y: cy - 20, w: 40, h: 40 };
  fillRoundRect(
    ctx,
    backBtn.x,
    backBtn.y,
    backBtn.w,
    backBtn.h,
    12,
    withAlpha(theme.btn, theme.id === 'dark' ? 0.72 : 0.6)
  );
  drawIcon(ctx, 'back', backBtn.x + backBtn.w / 2, cy, 20, theme.textGiven);

  // 难度
  const labelX = backBtn.x + backBtn.w + 10;
  drawText(ctx, info.difficultyLabel, labelX, cy, {
    size: FONT.md,
    color: theme.textGiven,
    weight: 'bold',
    baseline: 'middle',
  });
  if (info.subtitle) {
    drawText(ctx, info.subtitle, labelX, cy + 15, {
      size: 11,
      color: theme.lineBold,
      baseline: 'middle',
    });
  }

  // 返回热区：覆盖图标 + 难度文字，并撑满整条 HUD 高度。
  // 原来只有 44×44 的图标可点，玩家点「简单」这几个字毫无反应，
  // 体感上会觉得返回键很小、很难点。
  const labelW = measureText(ctx, info.difficultyLabel, FONT.md, 'bold');
  const backHit = {
    x: 0,
    y,
    w: Math.min(labelX + labelW + 12, screenW * 0.58),
    h,
  };

  const slots = hudRightSlots(screenW, info.heartsEnabled);
  const pause = { ...slots.pause, y: y + 6 };
  if (info.paused) {
    drawIcon(ctx, 'play', pause.x + 22, cy, 20, theme.textGiven);
  } else {
    drawIcon(ctx, 'pause', pause.x + 22, cy, 18, theme.textGiven);
  }

  // 计时（右对齐到红心左侧，与红心/暂停都不会挤在一起）
  const timerRight = slots.timerRight;
  drawText(ctx, info.timeText, timerRight, cy, {
    size: 20,
    color: theme.textGiven,
    weight: 'bold',
    align: 'right',
    baseline: 'middle',
  });

  // 红心（仅 MEDIUM / HARD）
  slots.heartCenters.forEach((hx, i) => {
    const alive = i < info.hearts;
    ctx.globalAlpha = alive ? 1 : 0.25;
    drawIcon(ctx, 'heart', hx, cy, 16, theme.err);
    ctx.globalAlpha = 1;
  });

  return { back: backHit, pause, heartCenters: slots.heartCenters, timerRight };
}

/**
 * 绘制工具栏（撤销 / 擦除 / 笔记 / 提示）—— §2.6 高度 64
 */
export type ToolId = 'undo' | 'erase' | 'notes' | 'hint';

export interface ToolHit {
  id: ToolId;
  rect: { x: number; y: number; w: number; h: number };
}

export function drawToolbar(
  ctx: Ctx,
  layout: Layout,
  theme: Theme,
  state: { canUndo: boolean; noteMode: boolean; hintLabel: string; hintEnabled: boolean }
): ToolHit[] {
  const { screenW } = layout;
  const { y, h } = layout.toolbar;
  const items: Array<{ id: ToolId; label: string; enabled: boolean; active?: boolean }> = [
    { id: 'undo', label: '撤销', enabled: state.canUndo },
    { id: 'erase', label: '擦除', enabled: true },
    { id: 'notes', label: '笔记', enabled: true, active: state.noteMode },
    { id: 'hint', label: state.hintLabel, enabled: state.hintEnabled },
  ];
  const icons: Record<ToolId, IconName> = {
    undo: 'undo',
    erase: 'erase',
    notes: 'notes',
    hint: 'hint',
  };

  const padX = 24;
  const gap = 8;
  const itemW = (screenW - padX * 2 - gap * (items.length - 1)) / items.length;
  const itemH = 48;
  const itemY = y + (h - itemH) / 2;
  const hits: ToolHit[] = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const x = padX + i * (itemW + gap);
    const rect = { x, y: itemY, w: itemW, h: itemH };
    hits.push({ id: it.id, rect });

    const bg = it.active ? withAlpha(theme.textUser, 0.14) : theme.surface;
    const stroke = it.active ? withAlpha(theme.textUser, 0.55) : withAlpha(theme.lineBold, 0.14);
    const fg = it.active ? theme.textUser : theme.textGiven;
    ctx.globalAlpha = it.enabled ? 1 : 0.35;
    fillRoundRect(ctx, x, itemY, itemW, itemH, 11, bg);
    strokeRoundRect(ctx, x + 0.5, itemY + 0.5, itemW - 1, itemH - 1, 11, stroke, 1);
    drawIcon(ctx, icons[it.id], x + itemW / 2, itemY + 16, 18, fg);
    drawText(ctx, it.label, x + itemW / 2, itemY + 35, {
      size: FONT.xs,
      color: it.active ? theme.textUser : theme.lineBold,
      weight: it.active ? 'bold' : 'normal',
      align: 'center',
      baseline: 'middle',
    });
    ctx.globalAlpha = 1;
  }
  return hits;
}

/**
 * 绘制数字键盘 —— §5.6
 *
 * 9 个键等宽横排；4/6 阶时只画前 n 个并整体居中，不留空槽。
 * 角标显示 remainingCount，为 0 时置灰禁用。
 */
export interface KeyHit {
  value: number;
  rect: { x: number; y: number; w: number; h: number };
  disabled: boolean;
}

export function drawKeypad(
  ctx: Ctx,
  layout: Layout,
  theme: Theme,
  board: BoardModel
): KeyHit[] {
  const n = board.n;
  const hits: KeyHit[] = [];

  // 按键矩形由 layout 统一算好，渲染只负责画
  for (let i = 0; i < n; i++) {
    const v = i + 1;
    const rect = layout.keyRects[i];
    if (!rect) continue;
    const remaining = board.remainingCount(v);
    const disabled = remaining <= 0;
    // 视觉是正方形（9×9 时边长只有 36px 左右），热区竖向补到 44 满足最小点击尺寸。
    // 横向不能扩：会与相邻键的热区重叠，点到隔壁数字。
    const hitH = Math.max(44, rect.h);
    hits.push({
      value: v,
      rect: { x: rect.x, y: rect.y + (rect.h - hitH) / 2, w: rect.w, h: hitH },
      disabled,
    });

    ctx.globalAlpha = disabled ? 0.3 : 1;
    // 圆角与字号都跟着边长走：4×4 的大键不至于显得方硬，9×9 的小键也不会糊成一团
    const radius = Math.max(8, Math.min(13, rect.w * 0.22));
    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius, disabled ? theme.btn : theme.surface);
    strokeRoundRect(
      ctx,
      rect.x + 0.5,
      rect.y + 0.5,
      rect.w - 1,
      rect.h - 1,
      radius,
      withAlpha(theme.lineBold, theme.id === 'dark' ? 0.34 : 0.18),
      1
    );
    drawText(ctx, String(v), rect.x + rect.w / 2, rect.y + rect.h / 2 + 1, {
      size: Math.min(28, rect.w * 0.58),
      color: theme.textGiven,
      weight: 'bold',
      align: 'center',
      baseline: 'middle',
    });
    // 剩余数量（§5.6）：右下角小字，不再画圆底。
    // 圆底在 36px 的 9×9 键上会压住数字右上角（截图里 2/3、5/8 糊成一团），
    // 改成右对齐的小字，贴着角落放，离居中的数字有足够间隙。
    if (!disabled) {
      drawText(ctx, String(remaining), rect.x + rect.w - 4, rect.y + rect.h - 4, {
        size: Math.max(9, Math.min(11, rect.w * 0.24)),
        color: withAlpha(theme.textUser, 0.7),
        weight: 'bold',
        align: 'right',
        baseline: 'bottom',
      });
    }
    ctx.globalAlpha = 1;
  }
  return hits;
}
