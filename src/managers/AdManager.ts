/**
 * 广告管理 —— 对齐规格书 §9
 *
 * 三个广告位：激励视频（复活/提示/解锁主题）、插屏（通关后下一局）、Banner（棋盘页底部）。
 *
 * 开发期 mock = true，直接回调成功，无需真实 adUnitId。
 * 上线前在 MP 后台创建 3 个广告位，把 id 填进 AD_UNITS。
 *
 * 铁律（§9.6）：广告失败时**绝不发放奖励**。必须提示失败，
 * 靠「每局 1 次免费提示」保底，保证流程不死锁。
 */

import type { AdState } from './Storage';
import { loadAdState, saveAdState } from './Storage';
import { HAS_WX, log, toast } from '../utils/platform';
import { todayStr } from '../utils/time';

// ---------------------------------------------------------------------------
// 广告位 ID —— 上线前替换
// ---------------------------------------------------------------------------
export const AD_UNITS = {
  /** 激励视频：ca-app-pub 风格的微信广告位 id，形如 adunit-xxxxxxxx */
  REWARDED: '',
  INTERSTITIAL: '',
  BANNER: '',
};

/** 开发期 Mock 开关。上线前置 false。 */
export let AD_MOCK = true;
export function setAdMock(v: boolean): void {
  AD_MOCK = v;
}

/** 插屏频控参数（§9.4） */
const INTERSTITIAL = {
  MIN_TOTAL_GAMES: 3, // 前 3 局不弹
  MIN_GAMES_SINCE_LAST: 2, // 距上次插屏至少 2 局
  MIN_INTERVAL_MS: 60000, // 距上次任意广告结束 ≥ 60 秒
};

// 微信广告类型（基础库 typings 未必完整，这里用最小接口）
interface RewardedAdLike {
  show: () => Promise<void>;
  load: () => Promise<void>;
  onClose: (cb: (res?: { isEnded: boolean }) => void) => void;
  onError: (cb: (err: { errCode: number; errMsg: string }) => void) => void;
  offClose?: (cb: (res?: { isEnded: boolean }) => void) => void;
  offError?: (cb: (err: { errCode: number; errMsg: string }) => void) => void;
}

interface InterstitialAdLike {
  show: () => Promise<void>;
  load: () => Promise<void>;
  onClose: (cb: () => void) => void;
  onError: (cb: (err: { errCode: number; errMsg: string }) => void) => void;
}

interface BannerAdLike {
  show: () => Promise<void>;
  hide: () => void;
  destroy: () => void;
  onResize: (cb: (size: { width: number; height: number }) => void) => void;
  onError: (cb: (err: { errCode: number; errMsg: string }) => void) => void;
  style: { top: number; left: number; width?: number; height?: number; realWidth?: number; realHeight?: number };
}

export type RewardResult = 'ok' | 'failed' | 'not_ended';

export class AdManager {
  private rewarded: RewardedAdLike | null = null;
  private interstitial: InterstitialAdLike | null = null;
  private banner: BannerAdLike | null = null;
  private adState: AdState;

  /** 激励视频单次回调挂载点 */
  private rewardResolve: ((r: RewardResult) => void) | null = null;

  constructor() {
    this.adState = loadAdState(todayStr());
  }

  get state(): AdState {
    return this.adState;
  }

  // -------------------------------------------------------------------------
  // 初始化
  // -------------------------------------------------------------------------
  init(): void {
    if (!HAS_WX) return;
    this.createRewarded();
    this.createInterstitial();
  }

  private createRewarded(): void {
    if (AD_MOCK || !AD_UNITS.REWARDED) {
      log.info('[ad] 激励视频使用 Mock 模式');
      return;
    }
    try {
      const w = wx as unknown as {
        createRewardedVideoAd?: (o: { adUnitId: string }) => RewardedAdLike;
      };
      if (typeof w.createRewardedVideoAd !== 'function') return;
      const ad = w.createRewardedVideoAd({ adUnitId: AD_UNITS.REWARDED });
      ad.onClose((res) => {
        const isEnded = res?.isEnded === true;
        this.finishReward(isEnded ? 'ok' : 'not_ended');
      });
      ad.onError((err) => {
        log.warn('[ad] 激励视频错误', err.errCode, err.errMsg);
        this.finishReward('failed');
      });
      this.rewarded = ad;
    } catch (e) {
      log.warn('[ad] 创建激励视频失败', e);
    }
  }

  private createInterstitial(): void {
    if (AD_MOCK || !AD_UNITS.INTERSTITIAL) return;
    try {
      const w = wx as unknown as {
        createInterstitialAd?: (o: { adUnitId: string }) => InterstitialAdLike;
      };
      if (typeof w.createInterstitialAd !== 'function') return;
      const ad = w.createInterstitialAd({ adUnitId: AD_UNITS.INTERSTITIAL });
      ad.onClose(() => {
        this.adState.lastAdEndTs = Date.now();
        this.persist();
      });
      ad.onError((err) => log.warn('[ad] 插屏错误', err.errCode, err.errMsg));
      this.interstitial = ad;
    } catch (e) {
      log.warn('[ad] 创建插屏失败', e);
    }
  }

  // -------------------------------------------------------------------------
  // 激励视频
  // -------------------------------------------------------------------------
  /**
   * 播放激励视频。
   * @returns 'ok' 正常完播（含畅玩卡跳过，§9.3）；'not_ended' 中途关闭；'failed' 加载/播放失败
   */
  async showRewarded(): Promise<RewardResult> {
    if (AD_MOCK) {
      // Mock：模拟 300ms 加载后成功
      await new Promise((r) => setTimeout(r, 300));
      this.markRewardedShown();
      return 'ok';
    }
    if (!this.rewarded) return 'failed';

    return new Promise<RewardResult>((resolve) => {
      this.rewardResolve = resolve;
      // 超时保护：15 秒无回调视为失败，避免 UI 卡死
      const timer = setTimeout(() => {
        if (this.rewardResolve) this.finishReward('failed');
      }, 15000);
      const origFinish = this.finishReward.bind(this);
      this.finishReward = (r: RewardResult) => {
        clearTimeout(timer);
        this.finishReward = origFinish;
        origFinish(r);
      };

      const ad = this.rewarded!;
      ad.show()
        .then(() => {
          /* 等待 onClose */
        })
        .catch(() => {
          // 首次 show 失败通常是未加载，重新 load 再试一次（§9.6 errCode 1000 重试）
          ad.load()
            .then(() => ad.show())
            .catch((e) => {
              log.warn('[ad] 激励视频二次播放失败', e);
              this.finishReward('failed');
            });
        });
    });
  }

  private finishReward(r: RewardResult): void {
    const cb = this.rewardResolve;
    this.rewardResolve = null;
    if (r === 'ok') this.markRewardedShown();
    cb?.(r);
  }

  // -------------------------------------------------------------------------
  // 插屏（§9.4 三重闸门）
  // -------------------------------------------------------------------------
  /**
   * 是否满足插屏展示条件。**纯查询，不改状态。**
   * 三重闸门全部满足才返回 true。
   */
  canShowInterstitial(now = Date.now()): boolean {
    const s = this.adState;
    // onGameFinished 会先自增 totalGamesPlayed，所以「刚打完第 3 局」时它已经是 3。
    // 必须用 <=：用 < 会让第 3 局结束就放行，等于前 3 局只挡了 2 局。
    if (s.totalGamesPlayed <= INTERSTITIAL.MIN_TOTAL_GAMES) return false;
    if (s.gamesSinceLastInterstitial < INTERSTITIAL.MIN_GAMES_SINCE_LAST) return false;
    if (now - s.lastAdEndTs < INTERSTITIAL.MIN_INTERVAL_MS) return false;
    return true;
  }

  /** 展示插屏。不满足条件或失败时静默返回 false，不影响主流程。 */
  async showInterstitial(): Promise<boolean> {
    if (!this.canShowInterstitial()) return false;

    if (AD_MOCK) {
      this.adState.gamesSinceLastInterstitial = 0;
      this.adState.lastAdEndTs = Date.now();
      this.persist();
      log.info('[ad] Mock 插屏展示');
      return true;
    }
    if (!this.interstitial) return false;

    try {
      await this.interstitial.show();
      this.adState.gamesSinceLastInterstitial = 0;
      this.adState.lastAdEndTs = Date.now();
      this.persist();
      return true;
    } catch {
      // 未加载，尝试 load 后不重试（插屏不值得阻塞玩家）
      try {
        await this.interstitial.load();
      } catch {
        /* 静默 */
      }
      return false;
    }
  }

  /** 每完成一局调用一次（§9.4） */
  onGameFinished(): void {
    this.adState.totalGamesPlayed += 1;
    this.adState.gamesSinceLastInterstitial += 1;
    this.persist();
  }

  /** 任意广告结束时间戳更新（用于 60 秒闸门） */
  markAdEnd(): void {
    this.adState.lastAdEndTs = Date.now();
    this.persist();
  }

  // -------------------------------------------------------------------------
  // Banner（§9.5）
  // -------------------------------------------------------------------------
  /**
   * 创建并展示 Banner。
   * @param topPx 物理像素坐标
   * @param leftPx 物理像素坐标
   */
  showBanner(topPx: number, leftPx: number): void {
    if (!HAS_WX || AD_MOCK || !AD_UNITS.BANNER) return;
    try {
      if (!this.banner) {
        const w = wx as unknown as {
          createBannerAd?: (o: {
            adUnitId: string;
            style: { left: number; top: number; width: number };
          }) => BannerAdLike;
        };
        if (typeof w.createBannerAd !== 'function') return;
        const info = wx.getWindowInfo();
        const banner = w.createBannerAd({
          adUnitId: AD_UNITS.BANNER,
          style: {
            left: leftPx,
            top: topPx,
            width: Math.min(info.windowWidth, 400) * info.pixelRatio,
          },
        });
        banner.onResize((size) => {
          // 居中：left = (屏宽 - 广告宽) / 2
          banner.style.left = Math.round((info.windowWidth * info.pixelRatio - size.width) / 2);
        });
        banner.onError((err) => log.warn('[ad] Banner 错误', err.errCode, err.errMsg));
        this.banner = banner;
      }
      void this.banner.show().catch(() => {
        /* 静默 */
      });
    } catch (e) {
      log.warn('[ad] Banner 创建失败', e);
    }
  }

  hideBanner(): void {
    if (!this.banner) return;
    try {
      this.banner.hide();
    } catch {
      /* 静默 */
    }
  }

  destroyBanner(): void {
    if (!this.banner) return;
    try {
      this.banner.destroy();
    } catch {
      /* 静默 */
    }
    this.banner = null;
  }

  // -------------------------------------------------------------------------
  private persist(): void {
    saveAdState(this.adState);
  }

  /** 记录一次激励视频展示：当日计数 +1，同时刷新 60 秒闸门的锚点 */
  private markRewardedShown(): void {
    const today = todayStr();
    if (this.adState.statDate !== today) {
      this.adState.statDate = today;
      this.adState.rewardedCountToday = 0;
    }
    this.adState.rewardedCountToday += 1;
    this.adState.lastAdEndTs = Date.now();
    this.persist();
  }
}

/** 统一的广告失败提示（§9.6：绝不发奖励） */
export function toastAdFailed(): void {
  toast('广告暂时不可用，请稍后再试');
}

/**
 * 是否真的会挂 Banner 广告。
 *
 * 布局会为 Banner 预留底部一条（100px）。广告位 id 没填时这条永远空着，
 * 白白吃掉棋盘的高度，所以布局必须先问一句「到底有没有 Banner」。
 */
export function hasBannerUnit(): boolean {
  return AD_UNITS.BANNER.length > 0;
}
