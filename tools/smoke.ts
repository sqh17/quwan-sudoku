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

interface CapturedAnalyticsEvent {
  name: string;
  params: Record<string, string | number>;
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
  analyticsEvents: CapturedAnalyticsEvent[];
} {
  const stats: DrawStats = { fillRect: 0, fillText: 0, fill: 0, stroke: 0, arc: 0, moveTo: 0, texts: [] };
  const rafQueue: Array<() => void> = [];
  const storage = new Map<string, string>();
  const audioPlays: string[] = [];
  const shareMessages: Array<{ title: string; imageUrl?: string; query?: string }> = [];
  const analyticsEvents: CapturedAnalyticsEvent[] = [];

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
      platform: 'ios',
    }),
    getSystemInfoSync: () => ({
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
      statusBarHeight: 20,
      safeArea: { top: 20, left: 0, right: 375, bottom: 667, width: 375, height: 647 },
      platform: 'ios',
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
    reportEvent: (name: string, params: Record<string, string | number>) => {
      analyticsEvents.push({ name, params: { ...params } });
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

  return { stats, rafQueue, storage, audioPlays, shareMessages, analyticsEvents };
}

// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  const { stats, rafQueue, storage, audioPlays, shareMessages, analyticsEvents } = installWxMock();

  console.log('\n[1] 加载入口（模拟小游戏启动）');
  // 直接 import 会执行 main.ts 顶层的启动代码
  const mod = await import('../src/main');
  check('入口模块加载成功', mod !== undefined);

  // 手动跑一帧：main.ts 里 start() 会 goto LOADING，
  // 但题库加载是 async 的，需要让微任务队列跑完
  await new Promise((r) => setTimeout(r, 100));
  check(
    '启动埋点已上报',
    analyticsEvents.some(
      (e) => e.name === 'app_launch' && e.params.new_user === 1 && e.params.from_share === 0
    ),
    JSON.stringify(analyticsEvents)
  );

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
  const mustHave = [
    '趣玩数独',
    '开始入门教学',
    '每日挑战',
    '今日待挑战',
    '入门路线',
  ];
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
  let tutorialInitialStep = '';
  let tutorialInitialText = '';
  let modalUiText = '';
  let tutorialReadStep = '';
  let tutorialTapStep = '';
  let tutorialFinalStep = '';
  let tutorialFinalValue = 0;
  let tutorialRuleText = '';
  let tutorialSkipPersisted = false;
  let tutorialHiddenStep = '';
  let exclusionInitialStep = '';
  let exclusionAfterDigitStep = '';
  let exclusionRuleText = '';
  let exclusionAfterUnitStep = '';
  let exclusionTargetStep = '';
  let exclusionFinalStep = '';
  let exclusionFinalValue = 0;
  let exclusionSeen = false;
  let exclusionRepeatStep = '';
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
    tutorialInitialText = uiStats.texts.join('|');
    modalUiText = tutorialInitialText;
    check(
      '设置弹窗已渲染',
      modalUiText.includes('设置') && modalUiText.includes('外观主题'),
      `实际文本=${modalUiText}`
    );
    check(
      '排行榜降级状态已渲染',
      modalUiText.includes('好友排行榜') && modalUiText.includes('排行榜暂不可用'),
      `实际文本=${modalUiText}`
    );
    tutorialInitialStep = guideScene.debugFlags()?.tutorialStep ?? '';
    const targetIndex = guideScene.debugFlags()?.tutorialTargetIndex ?? -1;
    const targetValue = guideScene.debugFlags()?.tutorialValue ?? 0;
    const targetRow = Math.floor(targetIndex / level.size);
    const targetCol = targetIndex % level.size;
    const cellSize = uiLayout.board.cellSize;
    guideScene.onTouchStart(
      uiLayout.board.x + (targetCol + 0.5) * cellSize,
      uiLayout.board.y + (targetRow + 0.5) * cellSize
    );
    tutorialReadStep = guideScene.debugFlags()?.tutorialStep ?? '';
    uiStats.texts.length = 0;
    guideScene.draw();
    tutorialRuleText = uiStats.texts.join('|');
    guideScene.onTouchStart(20, uiLayout.toolbar.y + 10);
    tutorialTapStep = guideScene.debugFlags()?.tutorialStep ?? '';

    const wrongValue = targetValue === 1 ? 2 : 1;
    const wrongKey = uiLayout.keyRects[wrongValue - 1];
    guideScene.onTouchStart(
      wrongKey.x + wrongKey.w / 2,
      wrongKey.y + wrongKey.h / 2
    );
    check(
      '教学关点错数字不推进步骤',
      guideScene.debugFlags()?.tutorialStep === 'TAP_NUMBER',
      `实际 ${guideScene.debugFlags()?.tutorialStep}`
    );

    const targetKey = uiLayout.keyRects[targetValue - 1];
    guideScene.onTouchStart(
      targetKey.x + targetKey.w / 2,
      targetKey.y + targetKey.h / 2
    );
    tutorialFinalStep = guideScene.debugFlags()?.tutorialStep ?? '';
    tutorialFinalValue = guideScene.debugFlags()?.cellValue ?? 0;

    const guideStorage = await import('../src/managers/Storage');
    const guidePlan = await import('../src/managers/EntryPlan');
    const skipProfile = guideStorage.defaultProfile();
    skipProfile.uniqueGuideSeen = false;
    skipProfile.exclusionGuideSeen = false;
    skipProfile.tutorialGuideSkipped = false;
    guideStorage.saveProfile(skipProfile);

    const skipScene = new PlayScene({
      canvas: uiCtx.canvas as unknown as Canvas,
      ctx: uiCtx,
      layout: uiLayout,
      audio,
      markDirty: () => undefined,
      goto: () => undefined,
    });
    skipScene.onEnter({
      bank: smokeBank,
      mode: 'ENTRY',
      level,
      resume: false,
      ads: new AdManager(),
      onExit: () => undefined,
      onNext: () => undefined,
    });
    skipScene.draw();
    skipScene.onTouchStart(uiLayout.screenW - 40, uiLayout.toolbar.y + 10);
    tutorialSkipPersisted = skipScene.debugFlags()?.tutorialGuideSkipped === true;

    const hiddenGuideScene = new PlayScene({
      canvas: uiCtx.canvas as unknown as Canvas,
      ctx: uiCtx,
      layout: uiLayout,
      audio,
      markDirty: () => undefined,
      goto: () => undefined,
    });
    hiddenGuideScene.onEnter({
      bank: smokeBank,
      mode: 'ENTRY',
      level,
      resume: false,
      ads: new AdManager(),
      onExit: () => undefined,
      onNext: () => undefined,
    });
    tutorialHiddenStep = hiddenGuideScene.debugFlags()?.tutorialStep ?? '';

    const exclusionLevel = guidePlan.buildEntryPlan(smokeBank).tutorial6[0];
    if (!exclusionLevel) throw new Error('缺少 6×6 教学题');
    const exclusionProfile = guideStorage.defaultProfile();
    for (const level4 of guidePlan.buildEntryPlan(smokeBank).tutorial4) {
      guideStorage.markCleared(exclusionProfile, level4.id, 'ENTRY', smokeBank.intro.length);
    }
    exclusionProfile.uniqueGuideSeen = true;
    exclusionProfile.exclusionGuideSeen = false;
    exclusionProfile.tutorialGuideSkipped = false;
    guideStorage.saveProfile(exclusionProfile);

    const exclusionLayout = computeLayout(
      {
        width: 375,
        height: 667,
        pixelRatio: 2,
        safeArea: { top: 20, left: 0, right: 375, bottom: 667, width: 375, height: 647 },
        statusBarHeight: 20,
        safeAreaTop: 20,
        platform: 'ios',
      },
      { n: 6 }
    );
    const exclusionScene = new PlayScene({
      canvas: uiCtx.canvas as unknown as Canvas,
      ctx: uiCtx,
      layout: exclusionLayout,
      audio,
      markDirty: () => undefined,
      goto: () => undefined,
    });
    exclusionScene.onEnter({
      bank: smokeBank,
      mode: 'ENTRY',
      level: exclusionLevel,
      resume: false,
      ads: new AdManager(),
      onExit: () => undefined,
      onNext: () => undefined,
    });
    exclusionScene.draw();
    exclusionInitialStep = exclusionScene.debugFlags()?.tutorialStep ?? '';
    const exclusionDigit = exclusionScene.debugFlags()?.tutorialValue ?? 0;
    const digitKey = exclusionLayout.keyRects[exclusionDigit - 1];
    exclusionScene.onTouchStart(digitKey.x + digitKey.w / 2, digitKey.y + digitKey.h / 2);
    exclusionAfterDigitStep = exclusionScene.debugFlags()?.tutorialStep ?? '';

    uiStats.texts.length = 0;
    exclusionScene.draw();
    exclusionRuleText = uiStats.texts.join('|');
    exclusionScene.onTouchStart(20, exclusionLayout.toolbar.y + 10);
    exclusionAfterUnitStep = exclusionScene.debugFlags()?.tutorialStep ?? '';

    const exclusionTargetIndex = exclusionScene.debugFlags()?.tutorialTargetIndex ?? -1;
    const exclusionRow = Math.floor(exclusionTargetIndex / 6);
    const exclusionCol = exclusionTargetIndex % 6;
    exclusionScene.onTouchStart(
      exclusionLayout.board.x + (exclusionCol + 0.5) * exclusionLayout.board.cellSize,
      exclusionLayout.board.y + (exclusionRow + 0.5) * exclusionLayout.board.cellSize
    );
    exclusionTargetStep = exclusionScene.debugFlags()?.tutorialStep ?? '';

    exclusionScene.onTouchStart(digitKey.x + digitKey.w / 2, digitKey.y + digitKey.h / 2);
    exclusionFinalStep = exclusionScene.debugFlags()?.tutorialStep ?? '';
    exclusionFinalValue = exclusionScene.debugFlags()?.cellValue ?? 0;
    exclusionSeen = guideStorage.loadProfile().exclusionGuideSeen;

    const exclusionRepeatScene = new PlayScene({
      canvas: uiCtx.canvas as unknown as Canvas,
      ctx: uiCtx,
      layout: exclusionLayout,
      audio,
      markDirty: () => undefined,
      goto: () => undefined,
    });
    exclusionRepeatScene.onEnter({
      bank: smokeBank,
      mode: 'ENTRY',
      level: exclusionLevel,
      resume: false,
      ads: new AdManager(),
      onExit: () => undefined,
      onNext: () => undefined,
    });
    exclusionRepeatStep = exclusionRepeatScene.debugFlags()?.tutorialStep ?? '';
  } catch (e) {
    uiError = String(e);
  }
  check('棋盘页与弹窗绘制无异常', uiError === '', uiError);
  const uiText = uiStats.texts.join('|');
  check('对局 HUD 已渲染', modalUiText.includes('00:42'), `实际文本=${modalUiText}`);
  check('通关弹窗已渲染', modalUiText.includes('通关'), `实际文本=${modalUiText}`);
  check('复活弹窗已渲染', modalUiText.includes('红心用完了'), `实际文本=${modalUiText}`);
  check(
    '首次入门教学从选格开始',
    tutorialInitialStep === 'SELECT_CELL' && tutorialInitialText.includes('第 1 步 · 找空格'),
    `步骤=${tutorialInitialStep} 文本=${tutorialInitialText}`
  );
  check('点击目标空格后进入规则说明', tutorialReadStep === 'READ_RULE', `实际 ${tutorialReadStep}`);
  check(
    '规则说明包含唯一余数依据',
    tutorialRuleText.includes('第 2 步') && tutorialRuleText.includes('只缺'),
    `实际文本=${tutorialRuleText}`
  );
  check('确认规则后进入数字选择', tutorialTapStep === 'TAP_NUMBER', `实际 ${tutorialTapStep}`);
  check(
    '点对数字后完成引导并填入正确值',
    tutorialFinalStep === 'OFF' && tutorialFinalValue > 0,
    `步骤=${tutorialFinalStep} 值=${tutorialFinalValue}`
  );
  check('跳过分步教学会持久化', tutorialSkipPersisted);
  check('已跳过的新局不再显示分步教学', tutorialHiddenStep === 'OFF', `实际 ${tutorialHiddenStep}`);
  check(
    '6×6 排除法教学从选数字开始',
    exclusionInitialStep === 'EXCLUSION_PICK_DIGIT',
    `实际 ${exclusionInitialStep}`
  );
  check(
    '选中数字后展示排除关系',
    exclusionAfterDigitStep === 'EXCLUSION_READ_UNIT' &&
      exclusionRuleText.includes('第 2 步 · 用排除法') &&
      exclusionRuleText.includes('其他空格都被挡住了'),
    `步骤=${exclusionAfterDigitStep} 文本=${exclusionRuleText}`
  );
  check(
    '排除说明后指出唯一位置',
    exclusionAfterUnitStep === 'TAP_CELL',
    `实际 ${exclusionAfterUnitStep}`
  );
  check(
    '点击唯一格后进入填数',
    exclusionTargetStep === 'TAP_NUMBER',
    `实际 ${exclusionTargetStep}`
  );
  check(
    '排除法教学完成并填入目标数字',
    exclusionFinalStep === 'OFF' && exclusionFinalValue > 0,
    `步骤=${exclusionFinalStep} 值=${exclusionFinalValue}`
  );
  check('排除法教学完成状态已持久化', exclusionSeen);
  check('排除法教学不会重复显示', exclusionRepeatStep === 'OFF', `实际 ${exclusionRepeatStep}`);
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
  const storageApi = await import('../src/managers/Storage');
  const { buildEntryPlan: buildSmokeEntryPlan } = await import('../src/managers/EntryPlan');
  const almostDone = storageApi.defaultProfile();
  for (const tutorialLevel of buildSmokeEntryPlan(smokeBank).tutorial.slice(1)) {
    storageApi.markCleared(almostDone, tutorialLevel.id, 'ENTRY', smokeBank.intro.length);
  }
  storageApi.saveProfile(almostDone);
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
  check(
    '通关埋点已上报',
    analyticsEvents.some(
      (e) =>
        e.name === 'level_clear' &&
        e.params.mode === 'ENTRY' &&
        e.params.mistakes === 0 &&
        e.params.hints === 0
    ),
    JSON.stringify(analyticsEvents.filter((e) => e.name === 'level_clear'))
  );
  check(
    '教学完成埋点已上报',
    analyticsEvents.some(
      (e) =>
        e.name === 'tutorial_done' &&
        e.params.stage === 'all' &&
        e.params.cleared === 12 &&
        e.params.total === 12
    ),
    JSON.stringify(analyticsEvents.filter((e) => e.name === 'tutorial_done'))
  );
  resumeScene.debugShare();
  check(
    '分享点击埋点已上报',
    analyticsEvents.some(
      (e) =>
        e.name === 'share_click' &&
        e.params.from === 'ENTRY' &&
        e.params.channel === 'friend' &&
        e.params.result === 'ok'
    ),
    JSON.stringify(analyticsEvents.filter((e) => e.name === 'share_click'))
  );

  console.log('\n[5] 存储初始化');
  // main.ts 启动时会写 USER_PROFILE_V1
  await new Promise((r) => setTimeout(r, 50));
  const profileKeys = [...storage.keys()].filter((k) => k.includes('USER_PROFILE'));
  check('已写入用户档案', profileKeys.length > 0, `keys=${[...storage.keys()].join(',')}`);

  const [{ HomeScene }, { buildEntryPlan }, { clearBoard, markCleared, saveProfile: persistProfile }] =
    await Promise.all([
      import('../src/scenes/HomeScene'),
      import('../src/managers/EntryPlan'),
      import('../src/managers/Storage'),
    ]);
  const homeCtx = {
    canvas: uiCtx.canvas as unknown as Canvas,
    ctx: uiCtx,
    layout: uiLayout,
    audio,
    markDirty: () => undefined,
    goto: () => undefined,
  };
  const startedModes: string[] = [];
  const continuedModes: string[] = [];
  let dailyCalls = 0;
  const homePayload = {
    bank: smokeBank,
    onStartNew: (mode: string) => void startedModes.push(mode),
    onContinue: (mode: string) => void continuedModes.push(mode),
    onDaily: () => void dailyCalls++,
    onUnlockTheme: async () => true,
  };
  const home = new HomeScene(homeCtx);
  persistProfile(defaultProfile());
  home.onEnter(homePayload);
  check('新用户大厅默认入门教学', home.debugActiveTab() === 'ENTRY', `实际 ${home.debugActiveTab()}`);
  uiStats.texts.length = 0;
  home.draw();
  const lockedHomeText = uiStats.texts.join('|');
  check(
    '新用户每日挑战显示教学锁',
    lockedHomeText.includes('完成入门教学后解锁') && lockedHomeText.includes('继续教学'),
    `实际文本=${lockedHomeText}`
  );
  clearBoard('ENTRY');
  home.debugTapDaily();
  check(
    '锁定每日挑战时点击继续教学会进入入门',
    startedModes.includes('ENTRY') &&
      !continuedModes.includes('ENTRY') &&
      dailyCalls === 0,
    `start=${startedModes.join(',')} continue=${continuedModes.join(',')} daily=${dailyCalls}`
  );
  home.debugTapTab('EASY');
  check('新用户可以直接进入简单档', home.debugActiveTab() === 'EASY', `实际 ${home.debugActiveTab()}`);
  home.debugTapTab('MEDIUM');
  check('新用户可以直接进入中等档', home.debugActiveTab() === 'MEDIUM', `实际 ${home.debugActiveTab()}`);
  home.debugTapTab('HARD');
  check('新用户可以直接进入困难档', home.debugActiveTab() === 'HARD', `实际 ${home.debugActiveTab()}`);
  home.debugTapTab('ENTRY');
  const doneProfile = defaultProfile();
  for (const lv of buildEntryPlan(smokeBank).tutorial) {
    markCleared(doneProfile, lv.id, 'ENTRY', smokeBank.intro.length);
  }
  persistProfile(doneProfile);
  home.onEnter(homePayload);
  check('教学完成后默认切到简单', home.debugActiveTab() === 'EASY', `实际 ${home.debugActiveTab()}`);
  uiStats.texts.length = 0;
  home.draw();
  const unlockedHomeText = uiStats.texts.join('|');
  check(
    '教学完成后每日挑战解锁',
    !unlockedHomeText.includes('完成入门教学后解锁') && unlockedHomeText.includes('今天还没挑战'),
    `实际文本=${unlockedHomeText}`
  );

  console.log('\n[5.1] 新手体验状态机（笔记 / 免费提示 / 插屏闸门）');
  {
    // 1) 笔记模式：填对一次后自动退出，避免「点数字变候选」的粘滞感
    //    （入门教学首局会先弹操作引导，这里取一道非教学关，走同一套 PlayScene 逻辑）
    const playScene = new PlayScene({
      canvas: uiCtx.canvas as unknown as Canvas,
      ctx: uiCtx,
      layout: uiLayout,
      audio,
      markDirty: () => undefined,
      goto: () => undefined,
    });
    const { buildEntryPlan: buildPlan } = await import('../src/managers/EntryPlan');
    const practiceLevel = buildPlan(smokeBank).practice[0] ?? level;
    const sol = practiceLevel.solution.split('').map(Number);
    const firstEmpty = practiceLevel.puzzle.split('').findIndex((ch: string) => ch === '0');
    const enter = (resume: boolean) =>
      playScene.onEnter({
        bank: smokeBank,
        mode: 'ENTRY',
        level: practiceLevel,
        resume,
        ads: new AdManager(),
        onExit: () => undefined,
        onNext: () => undefined,
      });
    enter(false);
    check('新局默认有免费提示', playScene.debugFlags()?.freeHintUsed === false);
    playScene.debugSelect(firstEmpty);
    const wrongValue = sol[firstEmpty] === 1 ? 2 : 1;
    playScene.debugTapKey(wrongValue);
    check(
      '填错后错误计数增加',
      playScene.debugFlags()?.mistakes === 1,
      `实际 ${playScene.debugFlags()?.mistakes}`
    );
    playScene.debugTapTool('notes');
    check('点「笔记」进入笔记模式', playScene.debugFlags()?.noteMode === true);
    playScene.debugSelect(firstEmpty);
    playScene.debugTapKey(sol[firstEmpty]);
    {
      const f = playScene.debugFlags();
      check('填入的是数字而不是候选（笔记模式下的正确行为）', f?.cellValue === sol[firstEmpty], `实际 cell=${f?.cellValue} notes=${f?.notes.join(',')}`);
    }
    check('填对后自动退出笔记模式', playScene.debugFlags()?.noteMode === false);

    // 2) 首次点提示：先弹「提示教思路」引导，确认后才真正给出提示
    {
      const fresh = await import('../src/managers/Storage');
      const prof = fresh.loadProfile();
      prof.hintCoachShown = false;
      fresh.saveProfile(prof);
    }
    enter(false);
    check('首次提示前引导未展示', playScene.debugFlags()?.hintCoachShown === false);
    playScene.debugTapTool('hint');
    check('首次点提示弹出引导', playScene.debugFlags()?.hintCoachOpen === true);
    check(
      '引导弹出时不消耗免费提示',
      playScene.debugFlags()?.freeHintUsed === false,
      '应在确认后才用掉免费次数'
    );
    playScene.debugConfirmHintCoach();
    check('确认后引导关闭', playScene.debugFlags()?.hintCoachOpen === false);
    check('确认后引导已持久化', playScene.debugFlags()?.hintCoachShown === true);
    check('确认后免费提示被用掉', playScene.debugFlags()?.freeHintUsed === true);
    check(
      '首次免费提示计入使用次数',
      playScene.debugFlags()?.hintsUsed === 1,
      `实际 ${playScene.debugFlags()?.hintsUsed}`
    );
    check(
      '首次提示埋点已上报',
      analyticsEvents.some(
        (e) =>
          e.name === 'hint_first' &&
          e.params.mode === 'ENTRY' &&
          e.params.size === practiceLevel.size
      ),
      JSON.stringify(analyticsEvents.filter((e) => e.name === 'hint_first'))
    );

    // 3) 免费提示按局发放：本局用掉后，新开一局应重新拥有
    enter(false);
    check('新开一局恢复免费提示', playScene.debugFlags()?.freeHintUsed === false);
    // 引导只出现一次：第二局点提示应直接给提示，不再弹卡
    playScene.debugTapTool('hint');
    check('引导不再二次弹出', playScene.debugFlags()?.hintCoachOpen === false);
    check('第二次提示直接生效', playScene.debugFlags()?.freeHintUsed === true);
    playScene.debugTapTool('hint');
    await new Promise((r) => setTimeout(r, 350));
    check(
      '激励视频结果埋点已上报',
      analyticsEvents.some(
        (e) => e.name === 'ad_result' && e.params.scene === 'hint' && e.params.result === 'ok'
      ),
      JSON.stringify(analyticsEvents.filter((e) => e.name === 'ad_result'))
    );

    // 4) 插屏闸门：前 3 局（含第 3 局结束）都不弹
    //    显式清掉广告状态，避免被前面用例写入的 AD_STATE 影响。
    //    注意 Storage 还有一层内存缓存，只删 wx storage 不够。
    storage.delete('AD_STATE_V1');
    const { saveAdState: persistAdState, defaultAdState } = await import('../src/managers/Storage');
    const { todayStr } = await import('../src/utils/time');
    persistAdState(defaultAdState(todayStr()));
    const ad = new AdManager();
    const openAt: number[] = [];
    for (let i = 1; i <= 6; i++) {
      ad.onGameFinished();
      if (ad.canShowInterstitial()) openAt.push(i);
    }
    // 前 3 局（含第 3 局结束）都不放行；第 4 局结束首次放行
    check('前 3 局结束不放插屏', !openAt.includes(1) && !openAt.includes(2) && !openAt.includes(3), `放行于 ${openAt.join(',')}`);
    check('第 4 局结束才允许插屏', openAt[0] === 4, `实际首次 ${openAt[0]}`);
  }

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
