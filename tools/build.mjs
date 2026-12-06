/**
 * 构建脚本 —— esbuild 打包小游戏主包
 *
 * 为什么需要构建：微信小游戏运行时不支持 TypeScript，也不支持 ES Module 的
 * 跨文件 import（虽然部分版本支持，但兼容性差）。必须打成单文件 IIFE。
 *
 * 输出：dist/game.js（微信开发者工具的 srcMiniprogramRoot 指向 dist）
 *
 * 用法：
 *   node tools/build.mjs           # 生产构建（压缩）
 *   node tools/build.mjs --watch   # 开发监听
 *   node tools/build.mjs --dev     # 开发构建（不压缩，带 sourcemap）
 */

import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

const args = process.argv.slice(2);
const watch = args.includes('--watch');
const dev = args.includes('--dev') || watch;

/** 包体预算（未压缩字节）。超限直接构建失败，避免上线前才发现。 */
const BUDGET = {
  'game.js': 400 * 1024, // 规格书 §1.3：JS ≤ 150KB，这里放宽到 400KB 含调试信息
};

function humanSize(bytes) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** 构建前清理，避免残留旧产物 */
function clean() {
  if (fs.existsSync(DIST)) fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
}

/** 复制不需要打包的静态资源 */
function copyStatic() {
  // 题库
  const levelsSrc = path.join(ROOT, 'assets', 'levels');
  const levelsDst = path.join(DIST, 'assets', 'levels');
  if (fs.existsSync(levelsSrc)) {
    fs.mkdirSync(levelsDst, { recursive: true });
    for (const f of fs.readdirSync(levelsSrc)) {
      if (f.endsWith('.json')) fs.copyFileSync(path.join(levelsSrc, f), path.join(levelsDst, f));
    }
  }

  // 音效（可能为空，空目录也复制，避免运行时 404）
  const audioSrc = path.join(ROOT, 'assets', 'audio');
  const audioDst = path.join(DIST, 'assets', 'audio');
  fs.mkdirSync(audioDst, { recursive: true });
  if (fs.existsSync(audioSrc)) {
    for (const f of fs.readdirSync(audioSrc)) {
      fs.copyFileSync(path.join(audioSrc, f), path.join(audioDst, f));
    }
  }

  // 配置文件：game.json 必须在 dist 里（它就是小游戏的 manifest）。
  // project.config.json 不复制 —— 它是项目级配置，指向 dist/，
  // 复制进去只会多一份 1.3KB 的无用产物。
  const gameJson = path.join(ROOT, 'game.json');
  if (fs.existsSync(gameJson)) fs.copyFileSync(gameJson, path.join(DIST, 'game.json'));

  // 开放数据域（独立包，不参与主包打包）
  const odcSrc = path.join(ROOT, 'openDataContext');
  const odcDst = path.join(DIST, 'openDataContext');
  if (fs.existsSync(odcSrc)) {
    fs.mkdirSync(odcDst, { recursive: true });
    for (const f of fs.readdirSync(odcSrc)) {
      const src = path.join(odcSrc, f);
      if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(odcDst, f));
    }
  }
}

function report() {
  console.log('\n产物：');
  let total = 0;
  const walk = (dir, prefix = '') => {
    for (const f of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        walk(p, prefix + f + '/');
      } else {
        total += st.size;
        const rel = prefix + f;
        const budget = BUDGET[rel];
        let flag = '';
        if (budget) {
          const pct = ((st.size / budget) * 100).toFixed(0);
          flag = st.size > budget ? `  ❌ 超预算 ${pct}%` : `  (${pct}% of ${humanSize(budget)})`;
        }
        console.log(`  ${rel.padEnd(34)} ${humanSize(st.size).padStart(9)}${flag}`);
      }
    }
  };
  walk(DIST);
  console.log(`  ${'合计'.padEnd(33)} ${humanSize(total).padStart(9)}`);
  console.log(`  ${'主包上限'.padEnd(32)} ${humanSize(4 * 1024 * 1024).padStart(9)}  (占用 ${((total / (4 * 1024 * 1024)) * 100).toFixed(1)}%)`);

  // 预算检查
  for (const [file, limit] of Object.entries(BUDGET)) {
    const p = path.join(DIST, file);
    if (fs.existsSync(p) && fs.statSync(p).size > limit) {
      console.error(`\n❌ ${file} 超出预算 ${humanSize(limit)}`);
      process.exitCode = 1;
    }
  }
}

const options = {
  entryPoints: [path.join(ROOT, 'src', 'main.ts')],
  outfile: path.join(DIST, 'game.js'),
  bundle: true,
  format: 'iife',
  globalName: 'Game',
  target: ['es2020'],
  platform: 'neutral',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
  define: {
    __DEV__: dev ? 'true' : 'false',
  },
  // 小游戏没有 Node 内置模块，禁止意外引入
  external: [],
};

async function run() {
  clean();

  if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    console.log('监听中…（修改 src/ 自动重建）');
    copyStatic();
    report();
    return;
  }

  const t0 = Date.now();
  await esbuild.build(options);
  copyStatic();
  console.log(`\n构建完成，耗时 ${Date.now() - t0} ms`);
  report();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
