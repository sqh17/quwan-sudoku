/**
 * 对局界面预览（开发用）
 *
 * 小游戏没有 DOM，Canvas 的绘制结果只能在真机/开发者工具里看。
 * 这里用一个极简的 Canvas2D → SVG 转译器，把 **真实的绘制代码**
 * （drawBoard / drawHud / drawToolbar / drawKeypad）跑一遍并输出 SVG，
 * 方便在没有设备的情况下审查版式、间距、字号。
 *
 * 用法：npx tsx tools/dev/preview.ts [out.svg] [--size=9] [--theme=dark]
 *
 * 注意：这不是像素级复刻（阴影、字体度量都是近似），
 * 只用于确认「有没有画歪、有没有互相遮挡」这类版式问题。
 */

import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Canvas2D → SVG 转译
// ---------------------------------------------------------------------------

interface Mat {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENT: Mat = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function mul(m: Mat, n: Mat): Mat {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

function apply(m: Mat, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}

const r2 = (v: number): string => (Math.round(v * 100) / 100).toString();

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface CtxState {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  globalAlpha: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  lineCap: string;
  lineJoin: string;
  m: Mat;
}

class SvgCtx {
  readonly out: string[] = [];
  fillStyle = '#000000';
  strokeStyle = '#000000';
  lineWidth = 1;
  globalAlpha = 1;
  font = 'normal 10px sans-serif';
  textAlign = 'start';
  textBaseline = 'alphabetic';
  lineCap = 'butt';
  lineJoin = 'miter';
  shadowColor = 'rgba(0,0,0,0)';
  shadowBlur = 0;

  private m: Mat = { ...IDENT };
  private stack: CtxState[] = [];
  private d: string[] = [];

  save(): void {
    this.stack.push({
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      globalAlpha: this.globalAlpha,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      lineCap: this.lineCap,
      lineJoin: this.lineJoin,
      m: { ...this.m },
    });
  }

  restore(): void {
    const s = this.stack.pop();
    if (!s) return;
    this.fillStyle = s.fillStyle;
    this.strokeStyle = s.strokeStyle;
    this.lineWidth = s.lineWidth;
    this.globalAlpha = s.globalAlpha;
    this.font = s.font;
    this.textAlign = s.textAlign;
    this.textBaseline = s.textBaseline;
    this.lineCap = s.lineCap;
    this.lineJoin = s.lineJoin;
    this.m = s.m;
  }

  translate(x: number, y: number): void {
    this.m = mul(this.m, { a: 1, b: 0, c: 0, d: 1, e: x, f: y });
  }

  rotate(rad: number): void {
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    this.m = mul(this.m, { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
  }

  scale(x: number, y: number): void {
    this.m = mul(this.m, { a: x, b: 0, c: 0, d: y, e: 0, f: 0 });
  }

  beginPath(): void {
    this.d = [];
  }

  closePath(): void {
    this.d.push('Z');
  }

  moveTo(x: number, y: number): void {
    const [X, Y] = apply(this.m, x, y);
    this.d.push(`M ${r2(X)} ${r2(Y)}`);
  }

  lineTo(x: number, y: number): void {
    const [X, Y] = apply(this.m, x, y);
    this.d.push(`L ${r2(X)} ${r2(Y)}`);
  }

  /** 用圆弧近似 canvas 的 arcTo（圆角矩形场景足够精确） */
  arcTo(x1: number, y1: number, _x2: number, _y2: number, r: number): void {
    const [X, Y] = apply(this.m, x1, y1);
    this.d.push(`A ${r2(r)} ${r2(r)} 0 0 1 ${r2(X)} ${r2(Y)}`);
  }

  arc(
    cx: number,
    cy: number,
    r: number,
    a0: number,
    a1: number,
    anticlockwise = false
  ): void {
    const [sx, sy] = apply(this.m, cx + r * Math.cos(a0), cy + r * Math.sin(a0));
    const sweep = anticlockwise ? 0 : 1;
    const full = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6;
    if (full) {
      const [mx, my] = apply(this.m, cx + r * Math.cos(a0 + Math.PI), cy + r * Math.sin(a0 + Math.PI));
      this.d.push(`M ${r2(sx)} ${r2(sy)}`);
      this.d.push(`A ${r2(r)} ${r2(r)} 0 1 ${sweep} ${r2(mx)} ${r2(my)}`);
      this.d.push(`A ${r2(r)} ${r2(r)} 0 1 ${sweep} ${r2(sx)} ${r2(sy)}`);
      return;
    }
    const [ex, ey] = apply(this.m, cx + r * Math.cos(a1), cy + r * Math.sin(a1));
    const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
    this.d.push(`M ${r2(sx)} ${r2(sy)}`);
    this.d.push(`A ${r2(r)} ${r2(r)} 0 ${large} ${sweep} ${r2(ex)} ${r2(ey)}`);
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    const [CX, CY] = apply(this.m, cpx, cpy);
    const [X, Y] = apply(this.m, x, y);
    this.d.push(`Q ${r2(CX)} ${r2(CY)} ${r2(X)} ${r2(Y)}`);
  }

  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void {
    const [A, B] = apply(this.m, c1x, c1y);
    const [C, D] = apply(this.m, c2x, c2y);
    const [X, Y] = apply(this.m, x, y);
    this.d.push(`C ${r2(A)} ${r2(B)} ${r2(C)} ${r2(D)} ${r2(X)} ${r2(Y)}`);
  }

  fill(): void {
    if (this.d.length === 0) return;
    this.out.push(
      `<path d="${this.d.join(' ')}" fill="${this.fillStyle}" fill-opacity="${r2(this.globalAlpha)}"/>`
    );
  }

  stroke(): void {
    if (this.d.length === 0) return;
    this.out.push(
      `<path d="${this.d.join(' ')}" fill="none" stroke="${this.strokeStyle}" ` +
        `stroke-opacity="${r2(this.globalAlpha)}" stroke-width="${r2(this.lineWidth)}" ` +
        `stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}"/>`
    );
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const pts = [
      apply(this.m, x, y),
      apply(this.m, x + w, y),
      apply(this.m, x + w, y + h),
      apply(this.m, x, y + h),
    ];
    this.out.push(
      `<polygon points="${pts.map(([X, Y]) => `${r2(X)},${r2(Y)}`).join(' ')}" ` +
        `fill="${this.fillStyle}" fill-opacity="${r2(this.globalAlpha)}"/>`
    );
  }

  fillText(text: string, x: number, y: number): void {
    const [X, Y] = apply(this.m, x, y);
    const size = fontOf(this.font).size;
    const anchor =
      this.textAlign === 'center' ? 'middle' : this.textAlign === 'right' ? 'end' : 'start';
    const baseline =
      this.textBaseline === 'middle'
        ? 'central'
        : this.textBaseline === 'top'
          ? 'text-before-edge'
          : this.textBaseline === 'bottom'
            ? 'text-after-edge'
            : 'auto';
    this.out.push(
      `<text x="${r2(X)}" y="${r2(Y)}" font-family="PingFang SC, system-ui, sans-serif" ` +
        `font-size="${r2(size)}" font-weight="${fontOf(this.font).weight}" ` +
        `text-anchor="${anchor}" dominant-baseline="${baseline}" ` +
        `fill="${this.fillStyle}" fill-opacity="${r2(this.globalAlpha)}">${esc(text)}</text>`
    );
  }

  measureText(text: string): { width: number } {
    const { size } = fontOf(this.font);
    let w = 0;
    for (const ch of text) {
      w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? size : size * 0.56;
    }
    return { width: w };
  }
}

function fontOf(f: string): { size: number; weight: string } {
  const m = /(\d+(?:\.\d+)?)px/.exec(f);
  return {
    size: m ? Number(m[1]) : 10,
    weight: /bold/.test(f) ? 'bold' : 'normal',
  };
}

// ---------------------------------------------------------------------------
// 渲染一帧对局界面
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const outArg = args.find((a) => !a.startsWith('--')) ?? 'preview/play.svg';
  const sizeArg = args.find((a) => a.startsWith('--size='));
  const themeArg = args.find((a) => a.startsWith('--theme='));
  const withHint = args.includes('--hint');
  const order = sizeArg ? Number(sizeArg.split('=')[1]) : 9;
  const themeId = (themeArg ? themeArg.split('=')[1] : 'paper') as
    | 'paper'
    | 'white'
    | 'dark'
    | 'wood';

  // platform.ts 的 HAS_WX 在模块加载时固定，必须先注入
  const g = globalThis as unknown as { wx?: Record<string, unknown> };
  g.wx = {
    getMenuButtonBoundingClientRect: () => ({
      top: 26,
      bottom: 58,
      left: 288,
      right: 375,
      width: 87,
      height: 32,
    }),
    getSystemInfoSync: () => ({
      windowWidth: 390,
      windowHeight: 844,
      pixelRatio: 3,
      statusBarHeight: 47,
      platform: 'ios',
      safeArea: { top: 47, bottom: 810, left: 0, right: 390, width: 390, height: 763 },
    }),
  };

  const { computeLayout } = await import('../../src/utils/layout');
  const { getTheme } = await import('../../src/ui/theme');
  const { drawBoard, drawHud, drawToolbar, drawKeypad } = await import('../../src/ui/BoardRenderer');
  const { BoardModel } = await import('../../src/core/BoardModel');
  const { renderHintBar } = await import('../../src/scenes/PlayScene');
  const { hasBannerUnit } = await import('../../src/managers/AdManager');

  const info = {
    width: 390,
    height: 844,
    pixelRatio: 3,
    safeArea: { top: 47, left: 0, right: 390, bottom: 810, width: 390, height: 763 },
    statusBarHeight: 47,
    safeAreaTop: 47,
    platform: 'ios',
  };

  // 与 PlayScene.onEnter 保持一致：没接 Banner 就不预留底部广告条
  const layout = computeLayout(info, { n: order, withBanner: hasBannerUnit() });
  const theme = getTheme(themeId);

  // 造一个已填一部分的盘面：给定 + 玩家填对 + 一格填错（验证标红）
  const blanks = order * order;
  const solution = Array.from({ length: blanks }, (_, i) => (i % order) + 1).join('');
  const puzzle = solution
    .split('')
    .map((c, i) => (i % 3 === 0 ? c : '0'))
    .join('');
  const level = { id: 'preview', size: order, maxLevel: 1, puzzle, solution } as never;
  const board = new BoardModel(level, { hearts: 3 });
  const sol = solution.split('').map(Number);
  const grid = puzzle.split('').map(Number);
  // 填几个正确的
  let filled = 0;
  for (let i = 0; i < blanks && filled < 4; i++) {
    if (grid[i] === 0) {
      grid[i] = sol[i];
      filled++;
    }
  }
  // 再填一个错的
  const wrongAt = grid.findIndex((v) => v === 0);
  if (wrongAt >= 0) grid[wrongAt] = (sol[wrongAt] % order) + 1;
  board.restore({ currentGrid: grid.join(''), notesGrid: '0'.repeat(blanks), heartsLeft: 2 });

  const ctx = new SvgCtx() as unknown as CanvasRenderingContext2D;
  const raw = ctx as unknown as SvgCtx;

  raw.fillStyle = theme.bg;
  raw.fillRect(0, 0, layout.screenW, layout.screenH);

  drawBoard(ctx, board, layout, theme, {
    selected: wrongAt,
    flashing: -1,
  });
  drawHud(ctx, layout, theme, {
    timeText: '02:14',
    hearts: 2,
    heartsEnabled: true,
    difficultyLabel: order === 4 ? '入门 4×4' : order === 6 ? '简单 6×6' : '中等 9×9',
    subtitle: '第 12 关',
    paused: false,
  });
  drawToolbar(ctx, layout, theme, {
    canUndo: true,
    noteMode: false,
    hintLabel: '提示',
    hintEnabled: true,
  });
  drawKeypad(ctx, layout, theme, board);
  if (withHint) {
    renderHintBar(ctx, layout, theme, {
      level: 2,
      explanation: '这一宫里，6 只能放在这一格——别的位置都被同一行或同一列的 6 排掉了。',
    });
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.screenW}" height="${layout.screenH}" ` +
    `viewBox="0 0 ${layout.screenW} ${layout.screenH}">` +
    raw.out.join('') +
    `</svg>`;

  const outPath = path.resolve(outArg);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, svg, 'utf8');
  fs.writeFileSync(
    outPath.replace(/\.svg$/, '.html'),
    `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#888}` +
      `svg{display:block}</style>${svg}`,
    'utf8'
  );
  console.log(`已生成 ${outPath}（${layout.screenW}×${layout.screenH}，${order} 阶，${theme.name}）`);
  console.log(
    `键盘：键 ${layout.keyRects[0].w.toFixed(1)}×${layout.keyRects[0].h.toFixed(1)}，` +
      `棋盘 ${layout.board.size}px，HUD 顶 ${layout.safeTop}`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
