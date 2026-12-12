# 趣玩数独项目规范

## 项目定位

- 微信原生小游戏，TypeScript 5.x + Canvas 2D，不使用游戏引擎。
- 纯 IAA 变现，零内购、零陌生人社交。
- 技术实现以《趣玩数独_开发规格书_v1.1.md》为准，商业与合规以《趣玩数独_项目白皮书_v6.3.md》为准。

## 当前状态

- 已完成：产品白皮书 V6.3、开发规格书 V1.1、Python 造题管线、1,364 道题数据（全部唯一、全量校验通过）。
- 已完成：**TypeScript 求解器移植**（`src/core/solver/`），1,364 题回归比对与 Python 版 `maxLevel` 判定 **100% 一致**。
- 已完成：**提示文案库**（25 套模板 / 7 个池），1,000 题实跑 43,202 步零残留、零连续重复。
- 已完成：**微信小游戏工程骨架与构建链**（`src/` + `tools/build.mjs` + `dist/`），`npm run build` 产出可直接导入微信开发者工具的包体。
- 已完成：**9×9 垂直切片核心玩法**——棋盘模型、输入判定、计时、存档/续玩、通关、Python 技巧链移植、每日挑战映射、广告封装（Mock 模式）。
- 已完成：**入门教学线**——4×4 6 关（L1 → L2）→ 6×6 6 关（L1 → L2）→ 238 道自由练习；4×4 完成后解锁简单档，12 关完成后开放每日挑战。
- 已完成：**Canvas 视觉组件体系**——卡片/按钮/阴影/自动对比色、矢量图标、大厅/加载页/棋盘页/弹窗统一视觉层级。
- 已完成：**设置页**——主题选择、暗色/原木广告解锁、音效开关、震动开关；对局震动遵循用户设置。
- 已完成：**7 个真实短音效**——统一由 `AudioHaptic` 预创建并复用，已接入大厅点击、选格、落子、错误、撤销、通关等事件。
- 已完成：**开放数据域排行榜**——累计通关榜、今日用时榜、排序过滤、共享 Canvas 渲染和主域降级弹窗。
- 已完成：**战绩分享与同题挑战**——750×1000 离屏 Canvas 海报、个人最佳对比、同题挑战 query（`ch/t/bv`）、微信分享按钮、版本/题目不匹配时按同难度降级。
- 已完成：**真机稳定性修复**——启动期 storage 失败内存降级、分享首次点击响应、入门教学默认入口与首次引导、`build:device` 真机调试构建。
- 已完成：**新手留存调整**——教学线压缩为 12 关并增加阶段解锁；每日挑战在入门教学完成前锁定；大厅每日卡显示今日状态与连续天数；笔记模式填对后自动退出；免费提示改为每局一次；首次提示增加思路引导；插屏「前 3 局不弹」闸门修正。
- 已完成：**核心漏斗埋点客户端接入**——启动、教学完成、首次提示、通关、分享点击、广告结果六类事件已接入，等待微信后台配置事件与验收口径。
- 未开始：真实广告位 ID、开放数据域排行榜真机双账号联调、埋点后台配置与隐私合规、发布流程。

### 代码结构

```
src/
├── main.ts                  Game 类：canvas/DPR、场景切换、触摸分发、生命周期
├── core/
│   ├── BoardModel.ts        玩法唯一权威：输入判定、红心、撤销、笔记、提示应用
│   ├── DailyMapper.ts       每日挑战映射（UTC 纯日期 + 364 天循环）
│   └── solver/              TS 技巧链移植（见下）
├── managers/
│   ├── Storage.ts           §4 Schema 读写 + v1→v2 迁移
│   ├── LevelBank.ts         题库加载 / 按档检索 / toCells
│   ├── EntryPlan.ts         入门教学线 / 练习池 / 阶段进度
│   ├── AudioHaptic.ts       7 音效池 + 震动开关
│   ├── ShareManager.ts      战绩海报 / 微信分享 / 同题挑战
│   └── AdManager.ts         激励视频 / 插屏频控 / Banner（AD_MOCK=true）
├── scenes/
│   ├── Scene.ts             抽象场景 + RenderLoop（脏标记渲染）
│   ├── LoadingScene.ts
│   ├── HomeScene.ts         标题 + 四档难度 + 每日挑战入口
│   └── PlayScene.ts         棋盘 / HUD / 工具栏 / 键盘 / 提示条 / 三个弹窗
├── ui/                      theme / draw / BoardRenderer / WinModal / ReviveModal / SettingsModal / RankModal
├── utils/                   layout / platform / time
└── types/wx-game.d.ts       小游戏 Canvas 与 wx 游戏 API 补声明
```

### 构建产物（`npm run build`）

| 产物 | 体积 |
|---|---|
| `game.js` | 95.8 KB（预算 400 KB 的 24%） |
| `game.json` / `project.config.json` | < 1 KB |
| `openDataContext/index.js` | 6.1 KB |
| `assets/levels/*.json`（5 个） | 277 KB |
| 音效（7 个 m4a） | 39.1 KB |
| **合计** | **418.6 KB（主包上限 4 MB 的 10.2%）** |

## 常用验证

```bash
# 一键全验证（类型 + 回归 + 文案 + 每日 + 棋盘规则 + 冒烟），CI 门禁
npm run verify

# 分项
npm run typecheck        # tsc --noEmit
npm run regress          # 1,364 题逐题比对 maxLevel
npm run check:explain    # 模板数量 / 占位符 / 实跑 / 中文量词
npm run check:daily      # 364 天映射、星期难度、跨年边界、池不重复
npm run check:entry      # 入门 6 + 6 教学线、练习池、阶段切换
npm run check:rank       # 开放数据域累计榜/今日榜排序与过滤
npm run check:storage    # 真机存储失败降级与内存缓存
npm run check:board      # BoardModel 规则（输入/红心/撤销/笔记/存档往返）
npm run smoke            # Node 里 mock wx + Canvas，跑「启动→大厅→渲染」
npm run perf             # 性能测试

# 构建
npm run build            # 生产构建 → dist/
npm run build:dev        # 本地调试构建（内联 sourcemap，允许 1.2MB）
npm run build:device     # 真机调试构建（__DEV__=true，无 sourcemap）
npm run watch            # 监听重建

# Python 侧：造题与题库校验
python3 tools/generate_levels.py --verify assets/levels          # 校验 + 跨文件去重
python3 tools/generate_levels.py --all --daily --per-bucket 250 --seed 2026 --out assets/levels
python3 tools/generate_audio.py                                  # 重新生成 7 个短音效
```

造题脚本仅依赖标准库，**要求 Python 3.8+**（启动时自检版本）。实测环境为 Python 3.13，全量 1,364 题约 102 秒。

TS 侧依赖：Node 18+ / TypeScript 5.7 / tsx 4.19（`npm install` 安装，仅开发期需要，不进小游戏包体）。

### 开发版快进入口

仅在 `npm run build:dev` 产物中生效，通过微信开发者工具编译模式的启动参数使用：

```text
devEntry=4x4       重置入门进度，从 4×4 教学开始
devEntry=6x6       标记 4×4 教学完成，从 6×6 教学开始
devEntry=practice  标记 12 道教学完成，直接进入自由练习
devEntry=6x6&devSave=completed  构造一份已完成的 6×6 存档
```

开发构建的大厅右上角会持续显示 `DEV · 4×4`、`DEV · 6×6` 或 `DEV · 练习`，不依赖瞬时 Toast。

调试完成后必须执行 `npm run build`，确保最终 `dist/` 是生产包。

## 最近复核结果（2026-12-12）

- `npm run verify` 全绿：类型检查、1,364 题回归、文案、每日映射、入门线、排行榜、存储降级、棋盘规则、冒烟测试与生产构建全部通过。
- 生产包 `game.js` 95.8 KB、合计 418.6 KB，占 4 MB 主包上限的 10.2%。
- `npm run build:device` 已验证：无 Source Map、`__DEV__=true`，体积与生产包相当；真机调试用它，发布仍用 `npm run build`。
- 题库仍为 1,364 题，跨文件重复清零；每日映射 364 天无重复索引。
- 剩余问题集中在外部审批、真机联调、埋点后台配置与隐私合规，已不阻塞客户端工程继续开发。

## 历史问题总结

#### 1. 每日挑战时区被二次偏移 (2026-12-06) —— 已修复

- **问题**: 规格书 §6.1 对 `2026-01-01` 计算得到 `dayOffset = -1`；且 `weekdayIdx = dayOffset % 7` 隐含"基准日是周一"的假设，而 `2026-01-01` 实际是**周四**，导致全部难度偏移。
- **原因**: ①日期字符串已带 `+08:00`，计算时又减去 8 小时（`getTime()` 返回的已是 UTC 时间戳）；②星期索引用日期差取模，而非取真实星期。
- **解决**: 改用 `Date.UTC(y, m-1, d)` 构造纯日期时间戳，全流程不混入时区；`weekdayIdx` 改为 `(getUTCDay() + 6) % 7`；`todayStr` 固定按 UTC+8 计算（不可用设备本地时区，否则改时区即可绕过防刷校验）。规格书 §6.1 已补三条强制约束。

#### 2. 挑战存档与通关进度模型缺失 (2026-12-06) —— 已修复

- **问题**: §10.2 使用 `SAVED_BOARD_CHALLENGE`，但 §4 存储 Key 表和 `SavedBoardSnapshot.difficulty` 未包含挑战模式；`UserProfile.progress` 只有数量，无法按 `levelId` 判断是否已通关。
- **原因**: 核心玩法新增了挑战模式，但持久化 Schema 未同步扩展。
- **解决**: 补齐 `SAVED_BOARD_CHALLENGE` 与 `'CHALLENGE'` 类型，新增 `challenge` 子字段（`opponentSeconds` / `bankVersion`）；`progress: number` 改为 `clearedBits` 位图（每档 250 字符 `'0'/'1'`，共约 4 KB），`progress` 改为实时派生，避免重玩重复计数。SCHEMA_VERSION 升至 2，并补 v1→v2 迁移。

#### 3. 主线与每日题库存在重复题 (2026-12-06) —— 已修复

- **问题**: 1,364 条记录中仅 1,230 个唯一 puzzle；每日池有 134 道与主线完全相同，其中 HARD 池重复 78/104。
- **原因**: 每日池与主线共用同一条随机序列——两次运行使用相同 `--seed`，RNG 从同一点开始，产出完全相同的前若干个盘面。
- **解决**: ①生成期维护全局 `Set<puzzleString>` 跨档共享；②每日池使用派生种子 `seed ^ 0x5F3759DF` 与主线隔离；③分两次运行时先扫描输出目录预热去重集合；④`--verify` 增加跨文件重复检查。修复后 1,364 题全部唯一。

#### 4. 入门题宫格数量与规格不一致 (2026-12-06) —— 已修复

- **问题**: 规格要求 4×4 与 6×6 各 125 题，实际 `intro.json` 为 137 题和 113 题。
- **原因**: 生成时用 `rng.choice([4,6])` 随机选择宫格尺寸，产生二项分布波动。
- **解决**: 改为配额表 `{4: 125, 6: 125}` 逐题扣减。修复后精确 125/125。

#### 5. 造题脚本环境未固定 (2026-12-06) —— 已修复

- **问题**: Python 3.9 执行 `--verify` 直接失败，错误为 `int` 没有 `bit_count`。
- **原因**: 使用了 `int.bit_count()`（需 Python 3.10+），且未声明版本下限。
- **解决**: 替换为可移植的 `popcount()`（预计算 0..1023 查表，超出范围回退 `bin(x).count("1")`），并在启动时校验 Python ≥ 3.8。现兼容 3.8+，性能无明显损失。

#### 6. "DLX 唯一解验证"表述与实现不符 (2026-12-06) —— 已修复

- **问题**: 白皮书与规格书均写作"舞蹈链（DLX）唯一解验证"，但实现从未使用 DLX。
- **原因**: 沿用早期设计稿表述，实现阶段改用位掩码回溯。
- **解决**: 实际实现为**位掩码 + MRV 的回溯计数求解器**（行/列/宫各一个整数掩码，选候选最少的空格展开，累计到 2 个解即返回）。两份文档表述已统一。

#### 7. `--verify` 未完全覆盖验收要求 (2026-12-06)

- **问题**: 当前校验未检查 id 格式与全局唯一性、`intro.json` 的 125/125 配额，也未在标准题库文件缺失时判定失败。
- **原因**: `verify_file` / `verify_daily` 重点验证题目本身，`verify_cross_file` 只检查 puzzle 重复；数据当前正确，但回归防线不完整。
- **解决**: 在 `--verify` 中增加题库清单完整性、id 格式、全局 id 唯一、每日池数量与入门宫格配额检查。

#### 8. 白皮书 V6.3 元数据未完全同步 (2026-12-06)

- **问题**: 封面已更新到 V6.3，但版本变更表停在 V6.2，文末文档索引仍写“白皮书 V6.2”；实际耗时仍写 95 秒，规格书和复核记录为 102 秒，HARD 耗时也存在 56/61 秒差异。
- **原因**: 正文按 V6.3 更新，版本记录和交叉引用未同步修改。
- **解决**: 增加 V6.3 变更记录，修正文末版本号和耗时口径。该问题不阻塞开发。

#### 9. 通关动作与模式规则的衔接需要显式分支 (2026-12-06)

- **问题**: §5.7 的唯一通关序列直接调用 `markCleared`，而 §6.4 和 §10.2 规定每日挑战、同题挑战不计入四档进度。
- **原因**: 通用通关流程与模式专属规则分属不同章节，没有在序列中写出条件。
- **解决**: 实现时按 `mode` 区分，仅普通四档模式调用 `markCleared`；每日与挑战模式只更新允许的字段。该问题不阻塞开发。

#### 10. 提示文案单调重复 (2026-12-06) —— 已修复

- **问题**: 抽查 `HARD_001` 的 53 步提示链，`HIDDEN_SINGLE_BOX` 连续命中 27 次，每次文案完全相同（"看这个宫：其他位置都被挡住了，只剩这一格能放 7。"）。玩家连续点提示会看到高度重复的话术。
- **原因**: `explain()` 是占位实现，每级只有 1 套文案；规格书 §7.3 要求**每级至少 3 套**随机选取。且 `HintStep` 缺少文案所需的上下文（单元类型、排除数字、数对的 a/b），模板无法填充。
- **解决**: ①新增 `src/core/solver/explain.ts` 模板库，7 个池共 25 套文案（L1-L4 各 4 套，L5 的 pointing/claiming/pair 各 3 套）；②`HintStep` 增加 `context: HintContext` 字段，承载 `unitKind` / `unitIndex` / `value` / `excludedValues` / `pairValues` / `subType`；③`makeExplainer({ avoidLast: true })` 记住各池上次索引，强制换模板，实现「同一局内连续不重复」；④新增 `tools/check-explain.ts` 自检（模板数量、占位符白名单、实跑 43,202 步零残留、零连续重复、中文量词禁忌）。
- **遗留**: L4 的 `excludedValues` 已改为「关联格已填数字的并集」（真实造成排除的数字），而非全集减目标值。

#### 11. 中文量词误用 (2026-12-06) —— 已修复

- **问题**: 初版文案出现「这条行上」「这一行上剩下的」「这一列上」等表述，读起来别扭。
- **原因**: 模板里用 `{unit}` 统一填充「行/列/宫」，再拼「上」，导致「行」被当作可加「条」和「上」的名词。
- **解决**: 占位符拆成三档——`{unit}`（这一行）、`{unitKind}`（行）、`{whole}`（整行）；模板本身不再拼「上」。`check-explain.ts` 的 `BAD_PATTERNS` 增加量词与方位词规则，可自动拦截回归。

#### 12. `miniprogram-api-typings` 不含小游戏 API (2026-12-06) —— 已修复

- **问题**: 声明 `Canvas` / `CanvasRenderingContext2D` 时 TS2304 报错；声明 `interface Wx extends GameApi {}` 后 `wx.onShow` 仍报「属性不存在」。
- **原因**: ①`tsconfig.json` 的 `lib` 只有 `ES2020`，没有 DOM，而小游戏的 `Canvas` 是全局注入的，不在任何 lib 里；②`miniprogram-api-typings` 只声明**小程序** API，`createCanvas` / `onTouchStart` / `getOpenDataContext` 等小游戏 API 全部缺失；③全局变量是 `declare let wx: WechatMiniprogram.Wx`，单独写 `interface Wx` 是新建了一个同名接口，**不会**与命名空间内的接口合并。
- **解决**: 新增 `src/types/wx-game.d.ts`，自行声明 `Canvas`、`CanvasRenderingContext2D`、`requestAnimationFrame`；小游戏 API 通过**声明合并**注入——`declare namespace WechatMiniprogram { interface Wx extends GameApi {} }`，这样才并入全局 `wx` 的类型。

#### 13. 输入判定顺序导致正确数字也被拦 (2026-12-06) —— 已修复

- **问题**: `check-board.ts` 有 4 条断言失败——在 600 ms 的「填错闪红」窗口内，即使填**正确**数字也被 `isLocked()` 拒绝，玩家必须等红闪结束才能继续，手感明显发涩。
- **原因**: `input()` 先判 `isLocked()` 再判对错，把「防连点」的锁误用成了「防一切输入」。
- **解决**: 先算 `const isCorrect = v === this.solution[idx]`，只在 `!isCorrect && !noteMode && isLocked()` 时才忽略；填对时顺带清掉 `wrongIdx`，避免红色残留在已填对的格子上。新增的 33 条断言锁住该行为。

#### 14. 红闪自清除但不触发重绘 (2026-12-06) —— 已修复

- **问题**: `flashingCell()` 内部判断超时后把 `wrongIdx` 置 -1，但没有任何代码因此触发 `draw()`，红色会一直留在屏上直到下一次输入。
- **原因**: 脏标记渲染模式下，「状态被 getter 顺手改了」这件事不会自动标记脏。
- **解决**: `PlayScene` 增加 `wasFlashing` 字段，在 `onTick()` 里比对前后状态，检测到 `true → false` 时主动 `markDirty()`。

#### 15. 首次启动从未写入用户档案 (2026-12-06) —— 已修复

- **问题**: `if (!p.schemaVersion) saveProfile(defaultProfile())` 恒为假，首启不落盘；若此时被系统清理存储，玩家进度直接归零。
- **原因**: `loadProfile()` 在存储为空时**返回** `defaultProfile()`，其 `schemaVersion` 已是 2，所以判空条件永远不成立——判的是「返回值有没有版本号」，而不是「存储里有没有值」。
- **解决**: `Storage.ts` 新增 `storageHasNoProfile()`，直接检查原始存储值是否为 `null`；`main.ts::start()` 改用该函数。

#### 16. 每日挑战通关后覆盖了普通模式存档 (2026-12-06) —— 已修复

- **问题**: 通关弹窗的「下一关」在 `DAILY` 模式下走了 `startNew('EASY')`，会把玩家当天的 EASY 进度覆盖掉。
- **原因**: `handleWinAction` 把「下一关」简单映射成 `DAILY → EASY`，没有区分模式的后续语义。
- **解决**: 按模式分流——`MAIN` 才 `startNew(diff)`；`DAILY` 直接 `onExit('home')`（每日只有一道，无「下一关」概念）；`CHALLENGE` 重试同一题。

#### 17. `AdState` 字段与规格 §4.2 不符 (2026-12-06) —— 已修复

- **问题**: 实现里是 `interstitialToday` / `dateStr` / `gamesToday` / `lastInterstitialAt` / `lastRewardedAt`，规格要求 `totalGamesPlayed` / `gamesSinceLastInterstitial` / `lastAdEndTs` / `rewardedCountToday` / `statDate`。
- **原因**: 先写实现后对规格，命名按直觉走，与文档脱节。
- **解决**: 按规格重写接口、`defaultAdState`（`gamesSinceLastInterstitial` 初值 99，保证首局不弹插屏）、`loadAdState`（跨天只重置 `rewardedCountToday`，不清空累计局数）；`lastRewardedAt` 的三处引用统一替换为 `markRewardedShown()`。

#### 18. 题库路径与 `miniprogramRoot` 配置错误 (2026-12-06) —— 已修复

- **问题**: `project.config.json` 写成 `srcMiniprogramRoot: "./"`，而构建产物在 `dist/`，开发者工具打开后找不到 `game.js`。
- **原因**: 骨架搭建时先按「源码即包体」写配置，加入 esbuild 构建后未同步。
- **解决**: 改为 `"miniprogramRoot": "dist/"`，移除已无意义的 `packOptions.ignore`，构建脚本也不再往 `dist/` 拷 `project.config.json`（省 1.3 KB 死重）；`game.json` 补 `"minVersion": "2.20.1"`。

#### 19. 冒烟测试的「绘制次数」断言无依据 (2026-12-06) —— 已修复

- **问题**: `绘制次数合理（>50 次）` 长期失败，实际 `fillRect: 1, fillText: 10, stroke: 0`。
- **原因**: 双重问题——①mock 的 `fill()` 是空实现，而 `drawRoundRect` 走的是 `beginPath → arcTo → fill`，不经过 `fillRect`，所以按钮和卡片完全没被计数；②`>50` 这个阈值是随手定的，不是从设计推导的，即使 mock 修好也只是「碰巧过」。
- **解决**: mock 增加 `fill` 计数与 `texts` 采集；断言改为**校验渲染内容**——必须出现「趣玩数独」「开始新局」「每日挑战」、四个难度标签齐全、以及形如 `n / m` 的通关进度。文案比调用次数强得多：数字对了就说明大厅按设计渲染了。

#### 23. `game.json` 的 `workers` 填了空字符串导致编译失败 (2026-12-06) —— 已修复

- **问题**: 微信开发者工具编译报错 `dist/game.json: ["workers"] 不能为 ""`。
- **原因**: 写 `game.json` 时照搬了模板结构，把 `workers` 填成了 `""`。但官方规范里 `workers` 是 **String 类型且可选**，语义是「Worker 代码放置的目录路径」——空字符串不是「不用」，而是「目录名是空的」，属于非法值。与之相对，`subpackages` 是 Object Array，空数组 `[]` 才是合法的。
- **解决**: 删除 `workers` 字段（不用 Worker 就省略），并在 `tools/build.mjs` 中加入 `validateGameJson()`：按官方文档逐字段校验类型 + 拦截空字符串 + 拦截非法 JSON。**现在这类错误在 `npm run build` 阶段就会失败并指出具体字段**，不必等开发者工具才暴露。
- **意义**: 开发者工具的报错信息只说「不能为 ""」，不说是哪个字段、期望什么类型，排查一次要翻官方文档。这种错误必须在构建期拦。

#### 24. 开发者工具会自动改写 `project.config.json` (2026-12-06) —— 记录

- **现象**: 首次导入项目后，工具自动写入真实 AppID（`touristappid` → `wx0fc6781efbcb6e6b`）、补充新版工具默认字段（`compileWorklet` / `packNpmManually` / `babelSetting` 等）、追加 `simulatorPluginLibVersion` / `isGameTourist` / `editorSetting`。
- **处理**: 这些改动**已提交**。AppID 必须在版本库里保持一致，否则协作者导入时会指向不同的小游戏账号。工具自动补充的字段是新版默认值，保留无害且能减少「工具版本升级后行为不一致」的困扰。
- **注意**: `private.config.json` 仍被 `.gitignore` 排除（官方明确不建议提交），那里的个人编译模式设置不入库。

#### 20. 移除无用代码与未使用参数 (2026-12-06) —— 已修复

- **问题**: `HomeScene` 导入了不存在的 `levelsCount`；`techniques.ts` 的 `hiddenSingleIn` 带一个从未使用的 `geo` 参数；多处未使用变量（`dirtyFlag`、`font`、`theme`、`board`、`todayStr` 等）；`PlayScene` 末尾有一组无意义的 `export { countCleared, isCleared, parseLevelIndex }`。
- **原因**: 迭代过程中残留，`noUnusedLocals` 未开启时不会报错。
- **解决**: 全部清理，`levelsCount` 改为 `levelsOf(bank, d).length`；`geo` 参数及其 3 处调用点删除后**重跑回归确认 1,364/1,364 仍一致**。

#### 21. 冒烟测试断言覆盖不足（首帧时机） (2026-12-06) —— 记录

- **现象**: 首帧执行时题库可能尚未加载完，此时画面是 `LoadingScene` 而非 `HomeScene`。
- **处理**: 冒烟脚本里 `await` 100 ms 等微任务跑完再驱动首帧，因此稳定落在大厅。若后续把题库改成 Worker 或分帧加载，该等待需要同步调整，否则断言会退化为检查加载页。
- **备注**: 这不是缺陷，是测试对异步时序的依赖，写在这里提醒维护者。

#### 22. 撤销不返还红心是刻意设计 (2026-12-06) —— 记录

- **说明**: §5.4 规定撤销只回退盘面与历史，**不**返还已扣红心。若返还，玩家可对同一格反复试错而不付代价，红心机制失效。实现严格遵循该规则，`check-board.ts` 有对应断言锁定，勿在优化时「顺手修正」。

#### 25. 真机不支持 ES2020 语法导致 game.js 启动失败 (2026-12-06) —— 已修复

- **问题**: 真机调试报 `invalid file: game.js`、`SyntaxError: Unexpected token ?`。产物中生成了可选链 `?.` 和空值合并 `??`。
- **原因**: esbuild 使用 `target: es2020`，而 `project.config.json` 关闭了 ES6/增强编译，真机 JSCore 将源码中的 ES2020 语法原样交给解析器。
- **解决**: 构建目标统一降为 ES2017，`tsconfig` 的 target/lib 同步为 ES2017；构建结束后用 TypeScript AST 检查 `game.js` 和开放数据域 JS，发现 `?.`、`??`、逻辑赋值时直接失败。`npm run verify` 现在会执行生产构建，防止回归。

#### 26. 视觉层级弱与暗色主题按钮对比度不足 (2026-12-06) —— 已修复

- **问题**: 卡片、键盘、工具栏和次级按钮共用同一套平面填充；白色主题卡片与背景同色；暗色主题浅蓝按钮配白字对比度不足；返回、暂停、撤销等使用文字字符，视觉不统一。
- **原因**: 早期 UI 直接在各场景调用基础绘制函数，没有高层组件、状态色、阴影和自动前景色规则。
- **解决**: 新增 `src/ui/icons.ts` 与 `src/ui/components.ts`，统一矢量图标、卡片阴影/边框、主次按钮和 `onColor()` 自动对比色；大厅重做难度 Tab、每日挑战与续玩卡，棋盘页统一 HUD、工具栏、键盘和暂停层，通关/复活弹窗同步升级。`tools/smoke.ts` 增加棋盘页和弹窗渲染覆盖。

#### 27. 难度 Tab 切换后的内容反馈不足 (2026-12-06) —— 已修复

- **问题**: Tab 高亮会移动，但四档题量都是 250，初始进度都是 0/250，下方每日挑战和主按钮文案相同，玩家会感觉切换没有生效。
- **原因**: Tab 只影响隐藏的进度和开始参数，页面没有展示难度专属信息。
- **解决**: 增加每档宫格尺寸、技巧等级和预计时长；最佳成绩无数据时显示“暂无最佳”；主按钮改为“开始新局 · 当前难度”或“换一局 · 当前难度”；同时给活动 Tab 增加轻阴影。

#### 28. 已完成存档恢复后卡在满盘界面 (2026-12-06) —— 已修复

- **问题**: 点击“继续游戏”后进入一个已填满的 6×6 棋盘，没有通关弹窗，也无法进入下一关。
- **原因**: `PlayScene.onEnter()` 恢复存档后只还原盘面和计时，没有重新检查 `isFull && isSolved`；同时异常退出路径可能把已完成盘面再次写成残局存档。
- **解决**: 恢复满盘且已解时立即走 `onWin()` 并显示结算弹窗；`persist()` 拒绝写入已完成盘面。冒烟测试新增“满盘存档恢复后进入 WIN 状态且清除存档”的回归断言。

#### 29. 开发构建被生产体积预算拦截 (2026-12-06) —— 已修复

- **问题**: `npm run build:dev` 内联 sourcemap 后 `game.js` 约 568KB，被生产包 400KB 预算判定失败。
- **原因**: 开发构建和生产构建共用同一体积红线。
- **解决**: 开发构建预算调整为 1.2MB，生产构建仍保持 400KB；最终发布前必须重新执行 `npm run build`。

#### 30. 音效与震动设置没有 UI 且震动不受开关控制 (2026-12-06) —— 已修复

- **问题**: `UserProfile` 已有 `soundOn` / `vibrateOn`，但大厅没有设置入口；对局震动始终触发，关闭开关也不会生效。
- **原因**: 设置字段只完成了 Schema，没有接入交互和运行时判断。
- **解决**: 新增 `SettingsModal`，接入主题选择、暗色/原木主题广告解锁、音效开关、震动开关；`PlayScene` 每局开始时读取 `vibrateOn`，所有震动统一经过开关判断。

#### 31. 音效资源格式由 MP3 调整为 AAC/M4A (2026-12-06) —— 记录

- **问题**: 规格书写明使用 7 个 mp3，但本机 `afconvert` 的 MP3 编码不可用，也没有 ffmpeg/lame。
- **原因**: 系统保留了 MP3 文件格式识别，但实际编码器返回 `ExtAudioFileSetProperty ('cfmt') failed ('fmt?')`。
- **解决**: 使用同为目标格式的 AAC/M4A，单声道、44.1kHz、96kbps 目标；7 个文件合计约 39KB。微信 `InnerAudioContext` 支持该格式，后续若发现机型兼容问题再补 MP3 资产。

#### 32. 同题挑战降级与分享海报时序 (2026-12-07) —— 已修复

- **问题**: ①`tryStartChallenge()` 在题库版本不一致或题目不存在时直接回大厅，与 §10.2「打开同难度新题」不符；②`ch` 未校验 `{DIFF}_{三位}` 格式，`t` 用 `parseInt` 会把 `42abc` 误判为合法；③海报异步生成期间点击分享会发出无图卡片。
- **解决**: ①`LevelBank.ts` 新增 `resolveChallenge()` 纯函数统一解析/降级，格式或用时非法则忽略，版本/题目不匹配则返回 `fallback` 难度并由 `startNew()` 接手；每日池 `DE/DM/DH` 映射到主线 `EASY/MEDIUM/HARD`；②`PlayScene` 增加 `sharePosterState`，海报未就绪时提示再点一次，生成失败才降级为无图分享；③冒烟测试覆盖格式、难度映射、接受/降级/忽略四条分支。

#### 33. 缺失分享版本号与小屏分享按钮 (2026-12-12) —— 已修复

- **问题**: 分享链接缺失 `bv` 时仍会被接受；通关弹窗三个按钮在 320px 小屏上，“分享战绩”文字空间过紧。
- **解决**: `resolveChallenge()` 将缺失 `bv` 与版本不一致统一处理为同难度降级；三按钮布局中的分享按钮文案改为“分享”。同时将 `.workbuddy-ai/` 加入 `.gitignore`，避免编辑器私有记忆误提交。

#### 34. 真机启动期 storage 写入失败 (2026-12-12) —— 已修复

- **问题**: 真机启动报 `APP-SERVICE-SDK:setStorageSync:fail TypeError: Failed to fetch`，首次档案写入失败后又误清理旧存档并重试。
- **原因**: `Game.start()` 过早主动写默认档案；`rawGet` 无法区分“存储为空”和“读取失败”；`rawSet` 对所有错误都执行存档清理。
- **解决**: 取消启动预写，默认档案先保存在内存；新增内存读写缓存；只有明确的容量不足错误才清理旧存档；普通 storage SDK 不可用时本次会话继续运行，恢复后正常持久化。新增 `check:storage` 回归测试。

#### 35. 真机首次点击分享无响应 (2026-12-12) —— 已修复

- **问题**: 入门首次通关后点击“分享”没有反应；开发者工具中尤其明显。
- **原因**: 开发者工具不会真正拉起小游戏分享面板；同时海报生成期间首次点击会被拦截，弹窗又被提前关闭。
- **解决**: 分享操作不再提前关闭结算弹窗；开发者工具显示明确提示；真机上即使海报尚未生成也立即拉起分享，避免第一次点击被吞。海报导出增加 1.5 秒超时，超时后降级为无图分享。

#### 36. 真机调试包触发 JSCore 保留目录错误 (2026-12-12) —— 已修复

- **问题**: 真机调试报 `以 "__" 开头和结尾的目录为保留目录：/__debug__/__jscore-debug__/openDataContext/index.js.png`。
- **原因**: 当时 `dist/game.js` 是 `build:dev` 产物，含内联 Source Map，体积约 701KB；开发者工具处理 JSCore 调试文件时把调试产物生成到保留目录。
- **解决**: 新增 `npm run build:device`，保留 `__DEV__=true`、`devEntry` 和 DEV 标识，但关闭 Source Map 并压缩，产物约 90KB。真机调试使用该构建；生产发布仍使用 `npm run build`。

#### 37. 发布配置与文档口径收口 (2026-12-12) —— 已修复

- **问题**: 开发者工具把 `project.config.json` 的 `es6` / `enhance` 改写为 `true`，并开启 `uploadWithSourceMap`；而构建链已把产物降到 ES2017 并做语法守卫，双重转译和 Source Map 上传只会放大体积、增加与旧真机 JSCore 的不确定。`agent.md` 体积数字与「最近复核结果」也滞后于实际构建。
- **解决**: 生产配置恢复 `es6:false` / `enhance:false` / `uploadWithSourceMap:false`；更新 `agent.md` 的体积、最近复核与已完成状态；白皮书补 V6.3 变更记录，修正 95→102 秒、56→61 秒、V6.2→V6.3 与 TS 移植状态。
- **注意**: `build:device` 保留 `__DEV__=true` 与 `devEntry` 快进能力，仅用于真机调试；提审上传必须使用 `npm run build` 后的生产包。

#### 38. 60 关入门教学曲线过于平缓 (2026-12-12) —— 已修复

- **问题**: 旧教学线为 4×4 20 关 + 6×6 40 关，前 20 关几乎都是 6 空位、随后大量 12 空位；第一关和第六十关难度接近，本质是重复练习，新玩家容易在首日流失。
- **原因**: 教学关数量按题库顺序绑定，没有按空位数和技巧链深度分层取样。
- **解决**: 改为 4×4 6 关 + 6×6 6 关，按空位档位取样并保证难度单调不减；剩余 238 题进入自由练习池。4×4 完成后解锁简单档，12 关完成后开放每日挑战。

#### 39. 新手每日挑战降级造成题库循环重复 (2026-12-12) —— 已修复

- **问题**: 曾计划把未完成教学的新手每日题从 MEDIUM 压到 EASY；由于 EASY 每日池只有 104 题，364 天映射会重复使用 104 次。
- **原因**: 用运行时降级绕开新手难度，破坏了 `DailyMapper` 「364 天题库各使用一次」的固定契约。
- **解决**: 恢复纯 364 天映射；入门教学完成前锁定每日挑战，大厅明确显示「完成入门教学后解锁」，完成后开放标准每日题。

#### 40. 核心漏斗埋点只有定义没有主流程调用 (2026-12-12) —— 已修复

- **问题**: `analytics.ts` 已定义六类事件，但主流程从未调用；`noUnusedLocals` 因未使用导入直接阻塞类型检查，线上也无法判断教学、提示、分享和广告的实际转化。
- **原因**: 埋点模块先于业务接入落地，缺少字段来源和统一触发时机。
- **解决**: 在 `main.ts` / `PlayScene.ts` 接入启动、教学完成、首次提示、通关、分享和广告结果；记录错误数与提示数，免费提示仅在成功应用后计数；冒烟测试通过 mock `wx.reportEvent` 验证事件内容。

## 架构决策记录

### ADR-001 不接入微信云开发（2026-12-06）

**决策**：MVP 阶段不接入云开发（CloudBase），不建任何自有后端。所有状态存本地。

**背景**：微信开发者工具创建项目时会询问是否开通云开发。需要明确这是个架构选择，不是随手勾的配置项。

**依据**：白皮书 v6.3 line 209「本项目不建后端，属可接受取舍」、line 268「明确不做：用户账号体系、云端存档、好友对战实时同步」；规格书 v1.1 line 610「不建后端的前提下无解，接受」。

**为什么不需要**：

| 功能 | 实现 | 是否依赖后端 |
|---|---|---|
| 存档 / 进度 | `wx.setStorageSync` | 否 |
| 每日挑战 | 本地日期算法算出题号，题库全在包内 | 否（关键设计） |
| 好友排行榜 | 开放数据域 + 微信侧 `setUserCloudStorage` | 否，走微信自有存储，不占云开发配额 |
| 广告 | 微信广告组件 | 否 |
| 分享 / 同题挑战 | 链接参数携带 `levelId` | 否 |

每日挑战不依赖后端的前提是**题库完整打进包体**（340 KB，占主包 8.3%），用 `Date.UTC` + 364 天循环在客户端算题号。防作弊靠 `todayStr` 固定 UTC+8（改设备时区无效），代价是防不住重装清空存储——该取舍已接受。

**不接入的理由**：①开通即产生费用与配额监控的心智负担；②数据上云后隐私声明中「不收集个人信息」需重写，引入合规审查；③它解决的全是白皮书已明确不做的需求。

**重新评估的触发条件**（出现任一才考虑，且应作为独立版本规划）：

1. 上线后留存数据显示「重装丢进度」是真实流失原因 → 加云存档。注意此时 `Storage.ts` 需处理本地/云端新旧判定、冲突合并、离线队列，改动量大，不要低估。
2. 好友排行榜被证实存在明显分数篡改 → 需将排行榜从开放数据域迁至云函数 + 云数据库，`openDataContext/index.js` 基本重写。
3. 需要远程开关功能或动态下发运营配置。

**注意**：不要在「顺手开一下也没坏处」的心态下开通。开通本身不产生代码变更，但会让后续每次涉及数据的讨论都要先想「这该走云还是走本地」，反而拖慢 MVP。

## 待验证事项（开发过程中确认）

- ~~TypeScript 版技巧链是否与 Python 版结果一致~~ —— **已验证（2026-12-06）**：`npm run regress` 1,364/1,364 一致，耗时 0.73 秒。
- ~~每日挑战映射是否正确~~ —— **已验证（2026-12-06）**：`npm run check:daily` 覆盖 364 天、星期难度序、2026→2027 跨年边界、三个池索引无重复。
- ~~工程能否在无 DOM 环境启动~~ —— **已验证（2026-12-06）**：`npm run smoke` 在 Node 里 mock `wx` + Canvas，启动 → 加载 1,364 题 → 渲染大厅 → 连跑 5 帧，无异常。
- **微信真机上的 Canvas、安全区、Banner 与键盘布局** —— 下一步首要事项，`layout.ts` 的 `computeLayout` 目前只按 `getWindowInfo` 推算，未经真机验证。
- **开放数据域排行榜能否稳定拉取好友数据** —— `openDataContext/index.js` 已写完但未联调，`getFriendCloudStorage` 的返回结构在真机与工具里可能不同。
- **激励视频、畅玩卡跳过、插屏频控的真实回调行为** —— 当前 `AD_MOCK = true`，`showRewarded()` 的三态（ok / failed / not_ended）在真实 SDK 下的触发条件需实测；尤其要确认「畅玩卡用户调 `showRewarded` 是否直接回 ok」，否则会多发奖励。
- **留存埋点口径与「不收集个人信息」隐私声明是否需调整** —— 客户端六类核心事件已接入，仍需在微信后台配置事件并确认隐私声明口径。
- **「纯 IAA 无需版号」的合规判断是否符合最新平台规则** —— 提审前必须复核。
- **包体在开启 ES6→ES5 转换后的体积变化** —— 当前 58.2 KB 是未转译体积，开发者工具的「增强编译」会放大，需实测是否仍在 400 KB 预算内。

## TypeScript 求解器移植记录（2026-12-06）

### 目录结构

```
src/core/solver/
├── types.ts           SolverState / HintStep / HintContext / Technique 接口（对齐 §7.1）
├── geometry.ts        单元/peers/boxOf 缓存（对齐 Python Board）
├── explain.ts         25 套教学文案模板 + makeExplainer（对齐 §7.3）
├── techniques.ts      5 个技巧 + CHAIN 注册表
└── humanSolver.ts     主循环 humanSolve / place / eliminate
```

### 回归结果

| 文件 | 通过 | 耗时 |
|---|---|---|
| intro.json | 250/250 | 27 ms |
| easy.json | 250/250 | 70 ms |
| medium.json | 250/250 | 90 ms |
| hard.json | 250/250 | 140 ms |
| daily.json | 364/364 | 133 ms |
| **合计** | **1,364/1,364** | **0.46 s** |

### 性能实测（vs §7.4 要求）

| 指标 | 要求 | 实测 |
|---|---|---|
| 单次 `solveStep` | < 5 ms | 0.0013 ms |
| 完整解一道 HARD | < 300 ms | 0.48 ms |

性能余量约 600 倍，无需增量维护优化。

### 移植要点（后续维护必读）

1. **遍历顺序即语义。** `humanSolve` 取「第一个命中的技巧」，同一盘面若多技巧同时可用，命中哪个取决于遍历顺序。`geometry.ts` 的单元顺序（行 → 列 → 宫）、`pointingOrPair` 的三段顺序（Pointing → Claiming → 显性数对）都必须与 Python 版逐行对应，**改动任何一处都要重跑 `npm run regress`**。
2. **状态回环检测用 (grid, candidates) 快照。** L5 只排除候选不填数，若排除后盘面无变化会死循环；Python 版用 `seen` 集合防环，TS 版同构实现。
3. **`Int8Array` / `Int16Array` 足够。** 盘面值 0-9、候选掩码最大 `0x1FF`（9 位），无需 Int32。
