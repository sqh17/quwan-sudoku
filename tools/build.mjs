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
 *   node tools/build.mjs --device  # 真机调试构建（保留 __DEV__，无 sourcemap）
 */

import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

const args = process.argv.slice(2);
const watch = args.includes('--watch');
const dev = args.includes('--dev') || watch;
const devFeatures = dev || args.includes('--device');

/** 包体预算（未压缩字节）。超限直接构建失败，避免上线前才发现。 */
const BUDGET = {
  // 生产包沿用 400KB 红线；开发包内联 sourcemap，不参与上线体积预算。
  'game.js': (dev ? 1200 : 400) * 1024,
};

const FORBIDDEN_RUNTIME_SYNTAX = new Map([
  [ts.SyntaxKind.QuestionDotToken, '可选链 ?.'],
  [ts.SyntaxKind.QuestionQuestionToken, '空值合并 ??'],
  [ts.SyntaxKind.QuestionQuestionEqualsToken, '逻辑赋值 ??='],
  [ts.SyntaxKind.BarBarEqualsToken, '逻辑赋值 ||='],
  [ts.SyntaxKind.AmpersandAmpersandEqualsToken, '逻辑赋值 &&='],
]);

function humanSize(bytes) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * 小游戏真机 JSCore 不保证支持 ES2020+ 语法。
 * 即使 project.config.json 打开增强编译，也不能把兼容性交给开发者工具。
 */
function validateBundleSyntax(file) {
  const code = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const issues = new Set();

  const visit = (node) => {
    const issue = FORBIDDEN_RUNTIME_SYNTAX.get(node.kind);
    if (issue) issues.add(issue);
    ts.forEachChild(node, visit);
  };
  visit(source);

  if (issues.size > 0) {
    throw new Error(
      `${path.basename(file)} 含真机不兼容语法：${Array.from(issues).join('、')}。` +
      '请检查 esbuild target 是否被改回 ES2020+。',
    );
  }
}

/**
 * 校验 game.json 的字段类型是否符合微信官方规范。
 *
 * 为什么需要：这类错误在微信开发者工具里才暴露，报错信息只说
 * 「["workers"] 不能为 ""」，不告诉你是哪个字段、期望什么类型，
 * 排查一次要翻官方文档。而且它在真机上传时才暴露的也有可能。
 *
 * 官方规范（developers.weixin.qq.com/minigame/dev/reference/configuration/app.html）：
 *   deviceOrientation String | showStatusBar Boolean | networkTimeout Object
 *   workers String | subpackages Object Array | openDataContext String
 *   resizable Boolean | plugins Object | permission Object
 *   requiredBackgroundModes Array | navigateToMiniProgramAppIdList Array
 *   darkmode Boolean
 *
 * 全部字段都是可选的，所以「没写」永远合法；写错了才是问题。
 */
const GAME_JSON_SCHEMA = {
  deviceOrientation: 'string',
  showStatusBar: 'boolean',
  networkTimeout: 'object',
  workers: 'string',
  subpackages: 'array',
  openDataContext: 'string',
  resizable: 'boolean',
  plugins: 'object',
  permission: 'object',
  requiredBackgroundModes: 'array',
  navigateToMiniProgramAppIdList: 'array',
  darkmode: 'boolean',
};

function validateGameJson(raw) {
  let cfg;
  try {
    cfg = JSON.parse(raw);
  } catch (e) {
    throw new Error(`game.json 不是合法 JSON：${e.message}`);
  }

  const problems = [];
  const typeOf = (v) => (Array.isArray(v) ? 'array' : typeof v);

  for (const [key, expected] of Object.entries(GAME_JSON_SCHEMA)) {
    if (!(key in cfg)) continue; // 未配置 = 使用默认值，合法
    const actual = typeOf(cfg[key]);
    if (actual !== expected) {
      problems.push(`  "${key}" 类型应为 ${expected}，实际为 ${actual}`);
    }
  }

  // 空字符串是高频坑：多数开发者以为「留个空值表示不用」，
  // 但微信对 String 字段会直接报 "不能为 ''"。
  for (const [key, value] of Object.entries(cfg)) {
    if (typeof value === 'string' && value.trim() === '') {
      problems.push(`  "${key}" 是空字符串 —— 微信会报 "不能为 ''"，请直接省略该字段`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`game.json 字段校验失败：\n${problems.join('\n')}`);
  }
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
  if (fs.existsSync(gameJson)) {
    validateGameJson(fs.readFileSync(gameJson, 'utf8'));
    fs.copyFileSync(gameJson, path.join(DIST, 'game.json'));
  }

  // 开放数据域（独立包，不参与主包打包）
  const odcSrc = path.join(ROOT, 'openDataContext');
  const odcDst = path.join(DIST, 'openDataContext');
  if (fs.existsSync(odcSrc)) {
    fs.mkdirSync(odcDst, { recursive: true });
    for (const f of fs.readdirSync(odcSrc)) {
      const src = path.join(odcSrc, f);
      if (fs.statSync(src).isFile()) {
        if (f.endsWith('.js')) validateBundleSyntax(src);
        fs.copyFileSync(src, path.join(odcDst, f));
      }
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

const runtimeGuardPlugin = {
  name: 'runtime-guard',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) return;
      validateBundleSyntax(path.join(DIST, 'game.js'));
      copyStatic();
      report();
    });
  },
};

const options = {
  entryPoints: [path.join(ROOT, 'src', 'main.ts')],
  outfile: path.join(DIST, 'game.js'),
  bundle: true,
  format: 'iife',
  globalName: 'Game',
  target: ['es2017'],
  platform: 'neutral',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
  plugins: [runtimeGuardPlugin],
  define: {
    __DEV__: devFeatures ? 'true' : 'false',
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
    return;
  }

  const t0 = Date.now();
  await esbuild.build(options);
  console.log(`\n构建完成，耗时 ${Date.now() - t0} ms`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
