/**
 * 场景基类与场景管理器 —— 对齐规格书 §3
 *
 * 设计取舍：
 *  - 不用 requestAnimationFrame 持续重绘（数独是静态画面，持续重绘白耗电）
 *  - 采用「脏标记 + 按需重绘」：状态变更时 markDirty()，主循环检测到脏才画
 *  - 但计时器需要每秒刷新 HUD，所以有 `needsTick` 机制按 1Hz 重绘
 */

import type { Layout } from '../utils/layout';
import type { AudioHaptic } from '../managers/AudioHaptic';

export type SceneId = 'LOADING' | 'HOME' | 'PLAY';

export interface SceneContext {
  canvas: Canvas;
  ctx: CanvasRenderingContext2D;
  layout: Layout;
  audio: AudioHaptic;
  /** 请求重绘 */
  markDirty: () => void;
  /** 切换场景 */
  goto: (id: SceneId, payload?: unknown) => void;
}

export abstract class Scene {
  readonly id: SceneId;
  protected ctx: SceneContext;

  constructor(id: SceneId, ctx: SceneContext) {
    this.id = id;
    this.ctx = ctx;
  }

  /** 进入场景 */
  abstract onEnter(payload?: unknown): void;

  /** 离开场景 */
  onExit(): void {}

  /** 绘制 */
  abstract draw(): void;

  /** 触摸开始；返回 true 表示已消费 */
  onTouchStart(_x: number, _y: number): boolean {
    return false;
  }

  /** 触摸移动 */
  onTouchMove(_x: number, _y: number): void {}

  /** 触摸结束 */
  onTouchEnd(_x: number, _y: number): void {}

  /** 屏幕尺寸变化（横竖屏切换 / 窗口调整） */
  onResize(_layout: Layout): void {}

  /** 每秒 tick（计时器驱动） */
  onTick(): void {}

  /** 微信 onShow */
  onShow(): void {}

  /** 微信 onHide */
  onHide(): void {}
}

/**
 * 主循环：脏标记驱动的按需渲染。
 *
 * 每帧检查 dirty 标志；只有脏了才真正执行 draw()。
 * 空闲时 CPU 占用接近 0，对手机续航友好。
 */
export class RenderLoop {
  private dirty = true;
  private running = false;
  private lastTickSecond = -1;
  private rafId: number | null = null;
  private scene: Scene | null = null;

  constructor(private readonly tickScene: () => Scene | null) {}

  markDirty(): void {
    this.dirty = true;
  }

  setScene(s: Scene | null): void {
    this.scene = s;
    this.dirty = true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private loop = (): void => {
    if (!this.running) return;

    // 1Hz tick：驱动计时器与 HUD 刷新
    const sec = Math.floor(Date.now() / 1000);
    if (sec !== this.lastTickSecond) {
      this.lastTickSecond = sec;
      const s = this.tickScene();
      if (s) {
        s.onTick();
        this.dirty = true; // 计时器变了，HUD 必须重画
      }
    }

    // 脏才画
    if (this.dirty) {
      this.dirty = false;
      const s = this.scene ?? this.tickScene();
      if (s) {
        try {
          s.draw();
        } catch (e) {
          console.error('draw 异常', e);
        }
      }
    }

    this.rafId = requestAnimationFrame(this.loop);
  };
}
