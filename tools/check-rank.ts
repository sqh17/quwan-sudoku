/**
 * 开放数据域排行榜协议测试。
 *
 * 在 Node VM 中执行 openDataContext/index.js，模拟微信好友数据，
 * 验证累计榜降序、今日榜过滤与升序。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
let failures = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

const texts: string[] = [];
const storageWrites: Array<Array<{ key: string; value: string }>> = [];
let messageHandler: ((msg: Record<string, unknown>) => void) | null = null;
let requestedKeys: string[] = [];

let transformScale = 1;
const fonts: string[] = [];
const sharedCtx = {
  fillStyle: '',
  font: '',
  textAlign: 'left',
  textBaseline: 'alphabetic',
  setTransform: (a: number) => {
    transformScale = a;
  },
  clearRect: () => undefined,
  fillRect: () => undefined,
  fillText: (text: string) => {
    texts.push(String(text));
    fonts.push(sharedCtx.font);
  },
  drawImage: () => undefined,
};
const sharedCanvas = {
  width: 300,
  height: 400,
  getContext: () => sharedCtx,
};

const friends = [
  {
    nickname: '甲',
    avatarUrl: '',
    KVDataList: [
      { key: 'totalCleared', value: '10' },
      { key: 'dailyBest', value: '90' },
      { key: 'dailyDate', value: '2026-12-06' },
    ],
  },
  {
    nickname: '乙',
    avatarUrl: '',
    KVDataList: [
      { key: 'totalCleared', value: '30' },
      { key: 'dailyBest', value: '70' },
      { key: 'dailyDate', value: '2026-12-06' },
    ],
  },
  {
    nickname: '丙',
    avatarUrl: '',
    KVDataList: [
      { key: 'totalCleared', value: '20' },
      { key: 'dailyBest', value: '60' },
      { key: 'dailyDate', value: '2026-12-05' },
    ],
  },
];

const wxMock = {
  getSharedCanvas: () => sharedCanvas,
  onMessage: (handler: (msg: Record<string, unknown>) => void) => {
    messageHandler = handler;
  },
  setUserCloudStorage: (opts: {
    KVDataList: Array<{ key: string; value: string }>;
    success: () => void;
  }) => {
    storageWrites.push(opts.KVDataList);
    opts.success();
  },
  getFriendCloudStorage: (opts: {
    keyList: string[];
    success: (res: { data: typeof friends }) => void;
  }) => {
    requestedKeys = opts.keyList;
    opts.success({ data: friends });
  },
  createImage: () => ({ src: '', onload: null as (() => void) | null }),
};

const sandbox = {
  wx: wxMock,
  console: { log: () => undefined, warn: () => undefined },
};
vm.runInNewContext(
  fs.readFileSync(path.join(ROOT, 'openDataContext/index.js'), 'utf8'),
  sandbox,
  { filename: 'openDataContext/index.js' }
);

console.log('\n[1] 分数上报');
messageHandler?.({
  type: 'report',
  totalCleared: 42,
  dailyBest: 83,
  dailyDate: '2026-12-06',
});
const written = storageWrites.at(-1) ?? [];
check('上报累计通关数', written.some((item) => item.key === 'totalCleared' && item.value === '42'));
check('上报每日用时', written.some((item) => item.key === 'dailyBest' && item.value === '83'));
check('上报每日日期', written.some((item) => item.key === 'dailyDate' && item.value === '2026-12-06'));

console.log('\n[2] 累计通关榜');
texts.length = 0;
fonts.length = 0;
messageHandler?.({
  type: 'render',
  width: 900,
  height: 1200,
  dpr: 3,
  tab: 'total',
  todayDate: '2026-12-06',
  theme: {
    bg: '#F5EFE0',
    surface: '#FFFBF0',
    cell: '#FFFDF7',
    textGiven: '#3A3226',
    lineBold: '#8B7355',
    textUser: '#B5651D',
  },
});
check('累计榜请求 totalCleared', requestedKeys.includes('totalCleared'));
const totalText = texts.join('|');
check(
  '累计榜按通关数降序',
  totalText.indexOf('乙') < totalText.indexOf('丙') && totalText.indexOf('丙') < totalText.indexOf('甲'),
  totalText
);
check('累计榜显示 30/10/20', totalText.includes('30') && totalText.includes('10') && totalText.includes('20'));
// 真机截图反馈：中间文字被缩到很小。根因是 sharedCanvas 用物理像素，
// 绘制却按逻辑像素写字号，主域 drawImage 缩回时又除了一个 dpr。
check('开放数据域按 dpr 缩放坐标系', transformScale === 3, `实际 ${transformScale}`);
check(
  '榜单字号保持逻辑像素（不再被 dpr 缩小）',
  fonts.some((f) => /13px sans-serif/.test(f)) && fonts.some((f) => /bold 16px sans-serif/.test(f)),
  fonts.join(' | ')
);

console.log('\n[3] 今日用时榜');
texts.length = 0;
messageHandler?.({
  type: 'render',
  width: 900,
  height: 1200,
  dpr: 3,
  tab: 'daily',
  todayDate: '2026-12-06',
  theme: {
    bg: '#F5EFE0',
    surface: '#FFFBF0',
    cell: '#FFFDF7',
    textGiven: '#3A3226',
    lineBold: '#8B7355',
    textUser: '#B5651D',
  },
});
check('今日榜请求 dailyBest/dailyDate', requestedKeys.includes('dailyBest') && requestedKeys.includes('dailyDate'));
const dailyText = texts.join('|');
check('今日榜过滤非今日成绩', !dailyText.includes('丙'), dailyText);
check('今日榜按用时升序', dailyText.indexOf('乙') < dailyText.indexOf('甲'), dailyText);
check('今日榜格式化用时', dailyText.includes('01:10') && dailyText.includes('01:30'), dailyText);

console.log('');
if (failures > 0) {
  console.error(`❌ 排行榜协议校验失败：${failures} 项\n`);
  process.exit(1);
}
console.log('✅ 排行榜协议校验通过\n');
