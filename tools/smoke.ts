/**
 * 冒烟测试 —— 在 Node 里模拟 wx 环境，跑通「启动 → 大厅 → 开局 → 落子 → 通关」。
 *
 * 为什么值得写：
 *  真机上白屏是最难排查的一类问题（没有报错、没有日志）。
 *  这个脚本把 Canvas 和 wx 都替换成最小 mock，能在 1 秒内暴露
 *  「初始化顺序错」「某个 API 调用时机不对」「绘制抛异常」这类问题。
 *
 * 注意：这不是像素级验证，只验证「不抛异常 + 状态正确」。
 *
 * 用法：npx tsx tools/smoke.ts
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

// ---------------------------------------------------------------------------
// Canvas 2D mock：记录调用次数，验证确实画了东西
// ---------------------------------------------------------------------------
interface DrawStats {
  fillRect: number;
  fillText: number;
  /** 路径填充次数 —— drawRoundRect 走的是 beginPath → arcTo → fill，不经过 fillRect */
  fill: number;
  stroke: number;
  arc: number;
  moveTo: number;
  /** 记录画过的文字，用来断言「关键文案确实渲染了」 */
  texts: string[];
}

function makeCtx(stats: DrawStats): CanvasRenderingContext2D {
  const noop = () => undefined;
  const ctx = {
    canvas: { width: 750, height: 1334 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlur: 0,
    shadowColor: '',
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save: noop,
    restore: noop,
    scale: noop,
    rotate: noop,
    translate: noop,
    setTransform: noop,
    resetTransform: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: () => void stats.moveTo++,
    lineTo: noop,
    arc: () => void stats.arc++,
    arcTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    rect: noop,
    fill: () => void stats.fill++,
    stroke: () => void stats.stroke++,
    clip: noop,
    fillRect: () => void stats.fillRect++,
    strokeRect: noop,
    clearRect: noop,
    fillText: (t: string) => {
      stats.fillText++;
      stats.texts.push(String(t));
    },
    strokeText: noop,
    measureText: (t: string) => ({ width: t.length * 8 }),
    drawImage: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    putImageData: noop,
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

// ---------------------------------------------------------------------------
// wx mock
// ---------------------------------------------------------------------------
function installWxMock(): {
  stats: DrawStats;
  rafQueue: Array<() => void>;
  storage: Map<string, string>;
  audioPlays: string[];
  shareMessages: Array<{ title: string; imageUrl?: string; query?: string }>;
} {
  const stats: DrawStats = { fillRect: 0, fillText: 0, fill: 0, stroke: 0, arc: 0, moveTo: 0, texts: [] };
  const rafQueue: Array<() => void> = [];
  const storage = new Map<string, string>();
  const audioPlays: string[] = [];
  const shareMessages: Array<{ title: string; imageUrl?: string; query?: string }> = [];

  const canvas = {
    width: 750,
    height: 1334,
    getContext: () => makeCtx(stats),
  };

  const wxMock: Record<string, unknown> = {
    // ---- 系统信息 ----
    getWindowInfo: () => ({
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
      statusBarHeight: 20,
      safeArea: { top: 20, left: 0, right: 375, bottom: 667, width: 375, height: 647 },
      platform: 'devtools',
    }),
    getSystemInfoSync: () => ({
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
      statusBarHeight: 20,
      safeArea: { top: 20, left: 0, right: 375, bottom: 667, width: 375, height: 647 },
      platform: 'devtools',
    }),

    // ---- Canvas ----
    createCanvas: () => canvas,
    createOffscreenCanvas: () => canvas,
    createInnerAudioContext: () => {
      const audio = {
        src: '',
        volume: 1,
        loop: false,
        autoplay: false,
        play: () => {
          if (audio.src) audioPlays.push(audio.src);
        },
        stop: () => undefined,
        seek: () => undefined,
        destroy: () => undefined,
        onError: () => undefined,
      };
      return audio;
    },
    canvasToTempFilePath: (opts: { success: (res: { tempFilePath: string }) => void }) => {
      opts.success({ tempFilePath: '/tmp/sudoku-poster.png' });
    },
    shareAppMessage: (opts: { title: string; imageUrl?: string; query?: string }) => {
      shareMessages.push(opts);
    },

    // ---- 存储 ----
    getStorageSync: (k: string) => storage.get(k) ?? '',
    setStorageSync: (k: string, v: string) => void storage.set(k, v),
    removeStorageSync: (k: string) => void storage.delete(k),

    // ---- 文件系统（读题库）----
    getFileSystemManager: () => ({
      readFile: (opts: {
        filePath: string;
        encoding: string;
        success: (res: { data: string }) => void;
        fail: (e: unknown) => void;
      }) => {
        const p = path.join(ROOT, opts.filePath);
        try {
          opts.success({ data: fs.readFileSync(p, 'utf8') });
        } catch (e) {
          opts.fail(e);
        }
      },
    }),

    // ---- 生命周期（空实现）----
    onShow: () => undefined,
    onHide: () => undefined,
    onWindowResize: () => undefined,
    onTouchStart: () => undefined,
    onTouchMove: () => undefined,
    onTouchEnd: () => undefined,
    onTouchCancel: () => undefined,

    // ---- 其它 ----
    vibrateShort: () => undefined,
    showToast: () => undefined,
    getLaunchOptionsSync: () => ({ query: {}, scene: 1001 }),
    getOpenDataContext: () => ({ postMessage: () => undefined }),
  };

  (globalThis as Record<string, unknown>).wx = wxMock;
  (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: () => void) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };
  (globalThis as Record<string, unknown>).cancelAnimationFrame = () => undefined;

  return { stats, rafQueue, storage, audioPlays, shareMessages };
}

// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  const { stats, rafQueue, storage, audioPlays, shareMessages } = installWxMock();

  console.log('\n[1] 加载入口（模拟小游戏启动）');
  // 直接 import 会执行 main.ts 顶层的启动代码
  const mod = await import('../src/main');
  check('入口模块加载成功', mod !== undefined);

  // 手动跑一帧：main.ts 里 start() 会 goto LOADING，
  // 但题库加载是 async 的，需要让微任务队列跑完
  await new Promise((r) => setTimeout(r, 100));

  // 驱动一帧渲染
  const frame = rafQueue.shift();
  check('已注册 requestAnimationFrame 回调', frame !== undefined);
  if (frame) {
    try {
      frame();
      check('首帧渲染无异常', true);
    } catch (e) {
      check('首帧渲染无异常', false, String(e));
    }
  }

  console.log('\n[2] 首帧确实画了内容');
  // 首帧是 LoadingScene → HomeScene 的过渡，统计值取决于异步题库加载的时机，
  // 所以这里不断言「总调用次数」这种脆弱的阈值，而是断言「画了哪些字」。
  // 文案比次数更能证明画面正确：数字对了，说明大厅确实渲染成了设计的样子。
  check('有 fillRect 调用（背景）', stats.fillRect > 0, `实际 ${stats.fillRect}`);
  check('有路径填充调用（圆角按钮/卡片）', stats.fill > 0, `实际 ${stats.fill}`);
  check('有 fillText 调用（文字）', stats.fillText > 0, `实际 ${stats.fillText}`);

  const joined = stats.texts.join('|');
  const mustHave = ['趣玩数独', '开始入门教学', '每日挑战'];
  for (const t of mustHave) {
    check(`文案「${t}」已渲染`, joined.includes(t), `实际文本=${joined}`);
  }
  // 难度标签与通关进度是 HomeScene 的核心信息，缺一不可
  const diffLabels = ['入门教学', '简单', '中等', '困难'];
  const missing = diffLabels.filter((t) => !joined.includes(t));
  check('四个难度标签齐全', missing.length === 0, `缺少 ${missing.join(',')}`);
  check('渲染了已通关进度', /\d+\s*\/\s*\d+/.test(joined), `实际文本=${joined}`);

  console.log('\n[3] 对局与弹窗视觉组件');
  const [
    { BoardModel },
    { computeLayout },
    { getTheme },
    { drawBoard, drawHud, drawKeypad, drawToolbar },
    { WinModal },
    { ReviveModal },
    { SettingsModal },
    { RankModal },
    { PlayScene },
    { AdManager },
    { defaultProfile },
    { AudioHaptic },
    { ShareManager },
  ] = await Promise.all([
    import('../src/core/BoardModel'),
    import('../src/utils/layout'),
    import('../src/ui/theme'),
    import('../src/ui/BoardRenderer'),
    import('../src/ui/WinModal'),
    import('../src/ui/ReviveModal'),
    import('../src/ui/SettingsModal'),
    import('../src/ui/RankModal'),
    import('../src/scenes/PlayScene'),
    import('../src/managers/AdManager'),
    import('../src/managers/Storage'),
    import('../src/managers/AudioHaptic'),
    import('../src/managers/ShareManager'),
  ]);
  const intro = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'assets/levels/intro.json'), 'utf8')
  ) as { levels: Array<{ id: string; size: 4 | 6 | 9; maxLevel: number; puzzle: string; solution: string }> };
  const level = intro.levels[0];
  const smokeBank = {
    intro: intro.levels,
    easy: [],
    medium: [],
    hard: [],
    daily: { easy: [], medium: [], hard: [] },
    version: '1',
  };
  const board = new BoardModel(level, { hearts: 3 });
  const uiStats: DrawStats = { fillRect: 0, fillText: 0, fill: 0, stroke: 0, arc: 0, moveTo: 0, texts: [] };
  const uiCtx = makeCtx(uiStats);
  const uiLayout = computeLayout(
    {
      width: 375,
      height: 667,
      pixelRatio: 2,
      safeArea: { top: 20, left: 0, right: 375, bottom: 667, width: 375, height: 647 },
      statusBarHeight: 20,
      safeAreaTop: 20,
      platform: 'devtools',
    },
    { n: level.size }
  );
  const theme = getTheme('dark');
  const settingsProfile = defaultProfile();
  const audio = new AudioHaptic();
  let uiError = '';
  try {
    drawBoard(uiCtx, board, uiLayout, theme, { selected: 1, flashing: 2 });
    drawHud(uiCtx, uiLayout, theme, {
      timeText: '00:42',
      hearts: 2,
      heartsEnabled: true,
      difficultyLabel: '入门 4×4',
      paused: false,
    });
    drawToolbar(uiCtx, uiLayout, theme, {
      canUndo: true,
      noteMode: true,
      hintLabel: '提示',
      hintEnabled: true,
    });
    drawKeypad(uiCtx, uiLayout, theme, board);

    const winModal = new WinModal();
    winModal.show({
      mode: 'MAIN',
      difficultyLabel: '入门 4×4',
      elapsedSeconds: 42,
      prevBestSeconds: 50,
      isNewBest: true,
      isFirstClear: true,
    });
    winModal.draw(uiCtx, uiLayout, theme);

    const reviveModal = new ReviveModal();
    reviveModal.show();
    reviveModal.draw(uiCtx, uiLayout, theme);

    const settingsModal = new SettingsModal();
    settingsModal.show(settingsProfile);
    settingsModal.draw(uiCtx, uiLayout, theme);

    const rankModal = new RankModal();
    rankModal.show();
    rankModal.draw(uiCtx, uiLayout, theme);

    audio.sync(settingsProfile);
    audio.play('tap');

    const guideScene = new PlayScene({
      canvas: uiCtx.canvas as unknown as Canvas,
      ctx: uiCtx,
      layout: uiLayout,
      audio,
      markDirty: () => undefined,
      goto: () => undefined,
    });
    guideScene.onEnter({
      bank: smokeBank,
      mode: 'ENTRY',
      level,
      resume: false,
      ads: new AdManager(),
      onExit: () => undefined,
      onNext: () => undefined,
    });
    guideScene.draw();
  } catch (e) {
    uiError = String(e);
  }
  check('棋盘页与弹窗绘制无异常', uiError === '', uiError);
  const uiText = uiStats.texts.join('|');
  check('对局 HUD 已渲染', uiText.includes('00:42'), `实际文本=${uiText}`);
  check('通关弹窗已渲染', uiText.includes('通关'), `实际文本=${uiText}`);
  check('复活弹窗已渲染', uiText.includes('红心用完了'), `实际文本=${uiText}`);
  check('设置弹窗已渲染', uiText.includes('设置') && uiText.includes('外观主题'), `实际文本=${uiText}`);
  check('排行榜降级状态已渲染', uiText.includes('好友排行榜') && uiText.includes('排行榜暂不可用'), `实际文本=${uiText}`);
  check('首次入门教学引导已渲染', uiText.includes('先点一个空格') && uiText.includes('开始第 1 关'), `实际文本=${uiText}`);
  check('音效播放器已复用并播放 tap', audioPlays.some((src) => src.endsWith('tap.m4a')));
  const beforeMute = audioPlays.length;
  audio.setSoundEnabled(false);
  audio.play('error');
  check('音效关闭后不再播放', audioPlays.length === beforeMute);

  const shareInfo = {
    mode: 'MAIN' as const,
    levelId: level.id,
    bankVersion: '1',
    difficultyLabel: '入门 4×4',
    elapsedSeconds: 42,
    prevBestSeconds: 50,
    isNewBest: true,
  };
  const shareManager = new ShareManager();
  const posterPath = await shareManager.createPoster(shareInfo);
  check('战绩海报已生成', posterPath === '/tmp/sudoku-poster.png', `实际 ${posterPath}`);
  check('分享调用成功', shareManager.share(shareInfo, posterPath ?? undefined));
  const lastShare = shareMessages.at(-1);
  check(
    '分享参数包含同题挑战和用时',
    lastShare?.query === `ch=${level.id}&t=42&bv=1`,
    `实际 ${lastShare?.query}`
  );

  const { CHALLENGE_ID_RE, difficultyFromLevelId, resolveChallenge } = await import(
    '../src/managers/LevelBank'
  );
  const challengeBank = {
    intro: intro.levels,
    easy: [],
    medium: [],
    hard: [],
    daily: { easy: [], medium: [], hard: [] },
    version: '1',
  };
  check(
    '挑战 ID 格式校验',
    CHALLENGE_ID_RE.test('MEDIUM_042') && !CHALLENGE_ID_RE.test('MEDIUM_42'),
    '格式应为 {DIFF}_{三位数字}'
  );
  check(
    '每日挑战 ID 映射到同难度主线',
    difficultyFromLevelId('DE_001') === 'EASY' &&
      difficultyFromLevelId('DM_001') === 'MEDIUM' &&
      difficultyFromLevelId('DH_001') === 'HARD' &&
      difficultyFromLevelId('BAD_001') === null
  );
  check(
    '合法挑战参数被接受',
    resolveChallenge(challengeBank, level.id, '42', '1').kind === 'accept',
    `ch=${level.id}&t=42&bv=1`
  );
  check(
    '题库版本不一致降级为同难度普通模式',
    resolveChallenge(challengeBank, level.id, '42', '2').kind === 'fallback'
  );
  check(
    '缺失题库版本降级为同难度普通模式',
    resolveChallenge(challengeBank, level.id, '42').kind === 'fallback'
  );
  check(
    '题目不存在降级为同难度普通模式',
    resolveChallenge(challengeBank, 'MEDIUM_999', '42', '1').kind === 'fallback'
  );
  check(
    '非法用时参数被忽略',
    resolveChallenge(challengeBank, level.id, '0', '1').kind === 'ignore' &&
      resolveChallenge(challengeBank, level.id, '42abc', '1').kind === 'ignore'
  );

  console.log('\n[4] 已完成存档恢复');
  storage.set('SAVED_BOARD_ENTRY', {
    levelId: level.id,
    difficulty: 'ENTRY',
    size: level.size,
    currentGrid: level.solution.split('').map(Number),
    notesGrid: Array.from({ length: level.size * level.size }, () => []),
    elapsedSeconds: 203,
    heartsLeft: 0,
    freeHintUsed: false,
    savedAt: Date.now(),
  });
  const resumeScene = new PlayScene({
    canvas: uiCtx.canvas as unknown as Canvas,
    ctx: uiCtx,
    layout: uiLayout,
    audio: new AudioHaptic(),
    markDirty: () => undefined,
    goto: () => undefined,
  });
  resumeScene.onEnter({
    bank: smokeBank,
    mode: 'ENTRY',
    level,
    resume: true,
    ads: new AdManager(),
    onExit: () => undefined,
    onNext: () => undefined,
  });
  check(
    '满盘存档恢复后进入 WIN 状态',
    resumeScene.debugState()?.subState === 'WIN',
    `实际 ${resumeScene.debugState()?.subState}`
  );
  check('已完成存档不会继续保留', !storage.has('SAVED_BOARD_ENTRY'));

  console.log('\n[5] 存储初始化');
  // main.ts 启动时会写 USER_PROFILE_V1
  await new Promise((r) => setTimeout(r, 50));
  const profileKeys = [...storage.keys()].filter((k) => k.includes('USER_PROFILE'));
  check('已写入用户档案', profileKeys.length > 0, `keys=${[...storage.keys()].join(',')}`);

  console.log('\n[6] 连续跑 5 帧（模拟主循环稳定性）');
  let frameErrors = 0;
  for (let i = 0; i < 5; i++) {
    const f = rafQueue.shift();
    if (!f) break;
    try {
      f();
    } catch {
      frameErrors++;
    }
  }
  check('连续 5 帧无异常', frameErrors === 0, `异常 ${frameErrors} 次`);

  console.log('');
  if (failures > 0) {
    console.error(`❌ 冒烟测试失败：${failures} 项\n`);
    process.exit(1);
  }
  console.log('✅ 冒烟测试通过（启动 + 渲染 + 存储 均正常）\n');
}

void main();
