/**
 * 小游戏专属类型补充
 *
 * 为什么需要这个文件：
 *  `miniprogram-api-typings` 是**小程序**的 typings，不含小游戏的 API：
 *   - wx.createCanvas() / wx.onTouchStart / wx.onShow / wx.onHide
 *   - 全局 Canvas / CanvasRenderingContext2D（小程序里这些是 DOM 类型，小游戏里是全局）
 *
 *  而 tsconfig 里 lib 不含 DOM（小游戏没有 DOM），所以必须自己声明。
 *
 * 原则：只声明本项目实际用到的成员，够用即可，不追求完整。
 */

// ---------------------------------------------------------------------------
// Canvas 全局类型
// ---------------------------------------------------------------------------
declare class Canvas {
  width: number;
  height: number;
  getContext(contextId: '2d'): CanvasRenderingContext2D;
  toTempFilePathSync(opts?: Record<string, unknown>): string;
}

declare interface CanvasRenderingContext2D {
  canvas: Canvas;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  shadowBlur: number;
  shadowColor: string;
  shadowOffsetX: number;
  shadowOffsetY: number;

  save(): void;
  restore(): void;
  scale(x: number, y: number): void;
  rotate(angle: number): void;
  translate(x: number, y: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  resetTransform(): void;

  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number, ccw?: boolean): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
  clip(): void;

  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;

  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  strokeText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };

  drawImage(image: unknown, dx: number, dy: number, dw?: number, dh?: number): void;

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;

  getImageData(x: number, y: number, w: number, h: number): ImageData;
  putImageData(data: ImageData, x: number, y: number): void;
}

declare interface CanvasGradient {
  addColorStop(offset: number, color: string): void;
}

declare interface CanvasPattern {
  setTransform(transform?: unknown): void;
}

declare interface ImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// 动画帧（小游戏全局提供）
// ---------------------------------------------------------------------------
declare function requestAnimationFrame(callback: (time: number) => void): number;
declare function cancelAnimationFrame(handle: number): void;

// ---------------------------------------------------------------------------
// wx 小游戏专属 API
//
// 注意：全局 `wx` 由 miniprogram-api-typings 声明为 `WechatMiniprogram.Wx`，
// 因此这里必须用 declaration merging 往同一个 namespace 里加成员，
// 不能自己声明一个 interface Wx（那样不会被合并）。
// ---------------------------------------------------------------------------
declare namespace WechatMiniprogram {
  interface WxTouch {
    identifier: number;
    clientX: number;
    clientY: number;
    pageX: number;
    pageY: number;
    force?: number;
  }

  interface WxTouchEvent {
    touches: WxTouch[];
    changedTouches: WxTouch[];
    timeStamp: number;
  }

  interface OpenDataContextLike {
    postMessage(msg: Record<string, unknown>): void;
    canvas?: Canvas;
  }

  interface GameInnerAudioContext {
    src: string;
    volume: number;
    loop: boolean;
    autoplay: boolean;
    play(): void;
    stop(): void;
    seek(position: number): void;
    destroy(): void;
    onError(cb: (res: { errMsg: string; errCode?: number }) => void): void;
  }

  interface CanvasToTempFilePathOptions {
    canvas: Canvas;
    fileType?: 'png' | 'jpg';
    quality?: number;
    success?: (res: { tempFilePath: string }) => void;
    fail?: (err: unknown) => void;
  }

  interface GameApi {
    /** 创建主屏 canvas（首次调用即上屏画布） */
    createCanvas(): Canvas;
    /** 离屏 canvas，用于生成分享海报 */
    createOffscreenCanvas(opts: { type: '2d' | 'webgl'; width: number; height: number }): Canvas;
    /** 开放数据域上下文 */
    getOpenDataContext(): OpenDataContextLike;
    /** 短音效播放器 */
    createInnerAudioContext(): GameInnerAudioContext;
    /** Canvas 导出图片 */
    canvasToTempFilePath(opts: CanvasToTempFilePathOptions): void;
    /** 拉起分享卡片 */
    shareAppMessage(opts: { title: string; imageUrl?: string; query?: string }): void;
    /** 显示右上角「···」菜单里的转发入口（不调用则菜单里没有转发） */
    showShareMenu(opts?: {
      withShareTicket?: boolean;
      menus?: Array<'shareAppMessage' | 'shareTimeline'>;
    }): void;
    /** 注册右上角菜单转发的自定义内容（不注册则用默认标题） */
    onShareAppMessage(
      cb: () => { title?: string; imageUrl?: string; query?: string }
    ): void;
    /**
     * 微信右上角胶囊按钮（「···」和「○」）的位置与尺寸，单位逻辑像素。
     *
     * 胶囊浮在页面最上层，任何自绘内容压进去都会被盖住，
     * 所以顶部布局必须用它算安全起点。
     */
    getMenuButtonBoundingClientRect?(): {
      width: number;
      height: number;
      top: number;
      bottom: number;
      left: number;
      right: number;
    };

    onTouchStart(cb: (res: WxTouchEvent) => void): void;
    onTouchMove(cb: (res: WxTouchEvent) => void): void;
    onTouchEnd(cb: (res: WxTouchEvent) => void): void;
    onTouchCancel(cb: (res: WxTouchEvent) => void): void;

    onShow(cb: (res?: { query?: Record<string, string>; scene?: number }) => void): void;
    onHide(cb: () => void): void;
    onWindowResize(cb: (res: { size: { windowWidth: number; windowHeight: number } }) => void): void;

    triggerGC(): void;
  }

  interface Wx extends GameApi {}
}
