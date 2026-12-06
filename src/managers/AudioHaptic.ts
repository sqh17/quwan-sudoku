/**
 * 音频与震动统一入口。
 *
 * 7 个音效在启动时预创建并复用，避免每次播放都创建 InnerAudioContext。
 */

import type { UserProfile } from './Storage';
import { HAS_WX, vibrateShort } from '../utils/platform';

export type SoundName =
  | 'tap'
  | 'place'
  | 'line'
  | 'error'
  | 'heartbreak'
  | 'undo'
  | 'win';

const SOUND_FILES: Record<SoundName, string> = {
  tap: 'assets/audio/tap.m4a',
  place: 'assets/audio/place.m4a',
  line: 'assets/audio/line.m4a',
  error: 'assets/audio/error.m4a',
  heartbreak: 'assets/audio/heartbreak.m4a',
  undo: 'assets/audio/undo.m4a',
  win: 'assets/audio/win.m4a',
};

export class AudioHaptic {
  private soundOn = true;
  private vibrateOn = true;
  private contexts: Partial<Record<SoundName, WechatMiniprogram.GameInnerAudioContext>> = {};

  constructor() {
    if (!HAS_WX || typeof wx.createInnerAudioContext !== 'function') return;
    for (const [name, src] of Object.entries(SOUND_FILES) as Array<[SoundName, string]>) {
      try {
        const audio = wx.createInnerAudioContext();
        audio.src = src;
        audio.volume = 0.65;
        audio.loop = false;
        audio.autoplay = false;
        audio.onError(() => undefined);
        this.contexts[name] = audio;
      } catch {
        // 单个音效初始化失败不应阻塞游戏。
      }
    }
  }

  sync(profile: UserProfile): void {
    this.soundOn = profile.soundOn;
    this.vibrateOn = profile.vibrateOn;
  }

  setSoundEnabled(enabled: boolean): void {
    this.soundOn = enabled;
  }

  setVibrationEnabled(enabled: boolean): void {
    this.vibrateOn = enabled;
  }

  play(name: SoundName): void {
    if (!this.soundOn) return;
    const audio = this.contexts[name];
    if (!audio) return;
    try {
      audio.stop();
      audio.seek(0);
      audio.play();
    } catch {
      try {
        audio.play();
      } catch {
        // 静默降级。
      }
    }
  }

  vibrate(type: 'light' | 'medium' | 'heavy' = 'light'): void {
    if (this.vibrateOn) vibrateShort(type);
  }

  destroy(): void {
    for (const audio of Object.values(this.contexts)) {
      try {
        audio?.destroy();
      } catch {
        // 静默。
      }
    }
    this.contexts = {};
  }
}
