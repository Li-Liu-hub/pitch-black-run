# 《Pitch Black Run》游戏开发手册

本文档面向参与维护、二次开发或评审 **Pitch Black Run** 的工程师，详细记录项目架构分层、设计模式应用、核心算法与确定性仿真机制、前后端契约、Game Feel 与体积优化工程实践，以及离线单文件打包与合规规范。

> 若想了解玩家侧机制与数值细节，请参阅 [《Pitch Black Run》游戏玩法手册](./gameplay-manual.md)；`2026-12-08` 战术重设计方案见 [战术重设计文档](./redesign/README.md)；完整游戏平衡参数与验收基线见 [SPEC.md](../SPEC.md)。

---

## 一、技术栈与硬性工程约束

### 核心依赖与版本
- **运行平台**：Reddit **Devvit Web**（`@devvit/start` / `@devvit/web` `0.15.6`，`devvit.json`）。**禁止**使用旧版 `@devvit/public-api` 或 Blocks API。
- **前端**：React `19.3.1`、自定义精简 CSS（基于 [NES.css v2.3.0](./licenses/NES.css.txt) 与 [index.css](../src/client/index.css)）、HTML5 Canvas 2D、Web Audio API + 压缩 PCM Foley 采样。
- **后端**：Hono `4.13.17`（运行于 Devvit Serverless Node 环境），状态持久化使用 `@devvit/web/server` 提供的 `redis`。
- **构建与语言**：Vite `8.3.7`、TypeScript `6.0.3`、Node.js（版本固定于 `.nvmrc`，`package.json` 要求 `>=24.0.0`）。

### 代码规范与平台限制（`AGENTS.md`）
1. **TypeScript 纪律**：
   - 使用 `type` 别名，**禁止**声明 `interface`。
   - 优先具名导出（named exports），避免默认导出。
   - **严格禁止使用 `as` 类型断言**，全部通过结构化缩窄（type guard）或范型约束推导。
2. **Devvit iFrame 前端沙盒约束**：
   - 外部跳转必须使用 `@devvit/web/client` 的 `navigateTo`，不可直接写死 `window.location` 跳转。
   - 轻提示/确认不得使用 `window.alert`，应使用 `showToast` / `showForm`（或剪贴板 API 配合 `showToast` 替代文件下载）。
   - HTML 入口严禁内联 `<script>` 标签，必须指向外部模块脚本（官方线上包规则）。
   - 每次修改或新增子版块菜单项，必须同步更新 [`devvit.json`](../devvit.json)。

---

## 二、总体架构与目录拓扑

系统采用“**共享确定性内核 + 双客户端入口 + 轻量无状态 HTTP 后端 + 离线单文件适配层**”的四层结构：

```mermaid
flowchart TB
  subgraph Client["src/client (Devvit iFrame / 离线 HTML)"]
    Splash["splash.html + splash.tsx<br/>信息流轻量入口 (Entrance)"]
    GameUI["game.html + game.tsx<br/>HUD + Control Pad + Field Guide + Results"]
    Hooks["hooks/useGame.ts · useKeyboard.ts · useAudio.ts"]
    ViewModel["hud-model.ts · result-client.ts · session.ts"]
    RenderAudio["renderer/{paint,effects,model,sprites,art}.ts<br/>audio/{synth,ambient,foley}.ts"]
  end

  subgraph Shared["src/shared (零 DOM/网络依赖确定性内核)"]
    Constants["constants.ts (EDITIONS 规则版本表)"]
    Maze["prng.ts · grid.ts · maze.ts (迷宫/FOV/BFS)"]
    Combat["loadout.ts · arsenal.ts · hunter.ts (职业/策略/猎手AI)"]
    Engine["engine.ts (Run 状态机 & replayActions 回放引擎)"]
    Contract["api.ts · types.ts · share.ts (DTO 与战绩评分)"]
  end

  subgraph Server["src/server (Devvit Serverless Hono + Redis)"]
    Entry["index.ts · routes/{api,game,menu,triggers}.ts · core/post.ts"]
    Domain["game/{daily,settlement,store}.ts"]
    Redis[("Devvit Redis (WATCH/MULTI/EXEC 事务)")]
  end

  subgraph Standalone["tools/standalone (离线单文件打包)"]
    Shim["devvit-shim.ts · local-api.ts (localStorage 模拟 /api/*)"]
    Builder["build.mjs → pitch-black-run.html"]
  end

  Client --> Shared
  Server --> Shared
  Standalone --> Client
  Standalone --> Shared
  GameUI --> Hooks --> ViewModel --> GameApi["game-api.ts (/api/*)"]
  GameApi --> Entry --> Domain --> Redis
```

### 目录职责速查

| 路径 | 职责与边界 |
| --- | --- |
| [`src/shared/`](../src/shared/) | 前后端共用确定性纯逻辑：**绝对禁止引入 DOM、React、Node 专属库或 `@devvit/web/*`**，保证同一份逻辑可在浏览器主线程、Node 测试、Devvit 服务端复现一模一样的每毫秒结果。 |
| [`src/client/`](../src/client/) | 双入口 UI 与多媒体表现层。`splash.html` 仅打包轻量看板，重型 Canvas 渲染器与音频合成留在 `game.html` 中，保障 Reddit 信息流首屏速度。 |
| [`src/server/`](../src/server/) | Hono HTTP API、菜单动作 (`/internal/menu/post-create`) 与安装触发器 (`/internal/triggers/on-app-install`)。通过 `store.ts` 封装 Redis 乐观锁事务。 |
| [`tools/standalone/`](../tools/standalone/) | 独立 Vite IIFE 打包器，注入 `@devvit/web/client` 垫片及拦截 `fetch('/api/*')` 的本地引擎，生成单文件 [`pitch-black-run.html`](../pitch-black-run.html)。 |
| [`tests/`](../tests/) | 基于 Node 原生 `--experimental-strip-types --test` 的 **69 项**单元测试、边界测试、Fuzz 与架构约束测试（配 `tests/fixtures/server.ts` 内存 Redis 模拟）。 |

---

## 三、核心设计模式与可维护性

项目通过以下模式替代深层条件分支与紧耦合状态：

1. **策略注册表模式（Strategy Registry）**
   - [`RUNNER_STRATEGIES`](../src/shared/arsenal.ts) 统一收口 2 位英雄（`knight` / `delver`）的步频、泥潭锁、火把加成、`canUseSkill` 就绪判定与 `activate` 效果。
   - [`RELIC_STRATEGIES`](../src/shared/arsenal.ts) 分派 `gold` / `boon` / `cursed` 三阶遗物收益。
   - [`HUNTER_ATTACK_STRATEGIES`](../src/shared/arsenal.ts) 与 [`HUNTER_PURSUIT_STRATEGIES`](../src/shared/hunter.ts) 解耦 Wolf / Lion / Tiger 的特技判定、冷却、眩晕下限与狂热走位逻辑。
   - [`TILE_EVENT_HANDLERS`](../src/shared/engine.ts) 映射格点触发事件（`relic` / `stun` / `flare` / `mud`）。
2. **外观模式（Facade）与数据驱动特效分发**
   - [`MazePainter`](../src/client/renderer/paint.ts) 对外暴露单个 `draw(...)` 入口，内部编排动画插值、摄像机前瞻、环境粒子、`VisualEffects`、地面缓存渲染与精灵绘制。
   - [`CUE_VFX_HANDLERS`](../src/client/renderer/effects.ts) 将逻辑层产出的轻量事件标签（`Cue`，如 `block` / `interrupt` / `breach` / `crash` / `expose` / `ward`）映射为粒子/震屏/顿帧/闪光视觉组合，彻底避免共享内核依赖 Canvas。
3. **版本化规则表（Versioned Rule Editions）**
   - [`constants.ts`](../src/shared/constants.ts) 通过 `EDITIONS`（`2026-11-29` → `2026-11-30` → `2026-12-01` → `2026-12-02` → `2026-12-03` → `2026-12-08`）按 `effectiveDate` 选择配置对象 `Rules`，并通过 `defineRules(...)` 强制校验奇偶尺寸、视野与冷却边界，确保历史对局与重放与当日完全一致；`2026-12-08` 启用 **`TACTICAL_REDESIGN = 1`**（关闭旧 `ACTION_OVERHAUL = 0`）、`HUNTER_PACE_PERCENT = 64`、`HUNTER_PRESSURE_BEATS = 10`、`MONSTER_ENRAGE_DURATION_MS = 5000`、`FLARE_DURATION_MS = 4500`、`FLARE_RADIUS_TILES = 6`、`STUN_DURATION_MS = 1000`、`MUD_LOCK_MS = 450` 与 `SMART_LOOT_PLACEMENT = 1`（同 `135ms` 步频、每局 1 层不自动回充技能、入口路标与裂纹墙、Q 照明+前烧泥、E 近距可见眩晕且不返还技能充能、满槽不吞地面补给、`800ms` 首击反应窗口）；`2026-12-03` Apex 等旧版本完整冻结保留。
4. **纯函数派生 View-Model**
   - [`deriveHudState`](../src/client/hud-model.ts) 将 `Run`、`DailyResponse`、`StartResponse`、威胁对象等底层状态纯函数式收敛为渲染所需的 `HudState`（例如：当 `boon === 'frostward'` 且 `frostWard === false` 时主动隐去护盾徽章，避免 UI 状态误导）。
5. **依赖注入（DI）与零 I/O 测试边界**
   - [`gameRoutes(deps, canPlay?)`](../src/server/routes/game.ts) 接收 `{ store, now, identity }` 依赖，可选传入访问守卫 `canPlay`。[`tests/fixtures/server.ts`](../tests/fixtures/server.ts) 模拟 Devvit Redis 事务与 RPC 并发冲突/断网丢失回执场景，使全套服务端契约可在本地无网络毫秒级跑完。

---

## 四、核心算法与确定性仿真机制

### 1. 每日迷宫生成与不变量保证（`src/shared/maze.ts`）
- **确定性种子**：`seedForDate(dateKey)` 使用 FNV-1a 哈希 `"pitch-black-run:" + dateKey` 喂给 `mulberry32` PRNG。
- **多策略拓扑生成（`selectLayoutStrategy`）**：
  - `2026-12-03 Apex Edition` 使用 `chamberLayout`：在 `17×17` 网格内雕刻 **3 间密室**，结合随机化通道与 **22% 回路破壁**，保留部分死角（`pruneDeadEnds`）放置高价值宝箱与补给，并分配房间主题。
  - 生成时会用 `searchPaths` 验证 **必须存在 2 条有效开局分支** 与 **1 条不含泥潭的最短路**，且起终点最短步数满足 `19–24` 步；遗物至少 3 枚布置在偏离主干最远路径的位置；泥潭分布禁止连续狭窄堵死路线。
- **三阶遗物分配与智能路径分区投放（`SMART_LOOT_PLACEMENT` & `TACTICAL_REDESIGN`）**：
  - `2026-12-08` 起启用 `placeSmartEvents`：基于真实路径 **BFS 步数分区 + 最远点最小间距约束（`pickSpaced`）** 分配 5 枚遗物（前段诱饵 `4–10` 步 → 中段解锁 `>=6` 步间距 → 密室 → 后段 → 深处支线死角）、3 枚照明弹与 2 枚闪光弹，杜绝道具扎堆；泥潭保持 `safeRoute` 最短路零阻碍且禁止狭窄走廊相邻堵路。
  - 在 `TACTICAL_REDESIGN > 0` 下，[`maze.ts`](../src/shared/maze.ts) 省略 `relicTiers`（仅在 `2026-12-03` Apex 等旧图保留三阶分派），并在主随机序列结束后调用不消耗随机数流位置的 `computeOpeningSigns`（生成起点两条岔路 `signs`：`lantern` 与 `mud`）与 `computeCrackedWalls`（提取至少省 `2` 步的 `crackedWalls` 捷径清单）。

### 2. 视野阴影投射与破墙通路抽象
- **递归 8 八分象限阴影投射（`computeShadowcast` in `src/shared/grid.ts`）**：计算玩家真实火把视野，`breachedWalls`（掘地者撞破的墙格）会动态加入透光通道集合。
- **严格不切角视线（`hasLineOfSight`）**：猎手视野与照明弹判断斜穿时检查拐角是否连通，不会隔着实心角偷看玩家。
- **统一通行抽象（`isWalkable` in `src/shared/arsenal.ts`）**：
  - 区分静态地形 `isPath(maze, cell)` 与本局动态可通行 `isWalkable(run, cell)`（`isPath || breachedWalls.has(key)`）。
  - **掘地者破墙跃迁细节（`engine.ts`）**：当 `breachLanding` 命中面前单层内墙且对面格 `isWalkable` 时，将墙加入 `breachedWalls` 并一次性跃迁落到对面通道格；之后玩家和猎手皆可正常穿行该破墙格。
  - **纯净战斗视效与即时指引**：[`game.tsx`](../src/client/game.tsx) 在画布上方展示全宽**主线目标进度条**（`.objective-bar`），并在开局未移动时呈现无遮挡操作的 **3 秒开局速览卡**（`.opening-card`）；[`paint.ts`](../src/client/renderer/paint.ts) 与 [`MazeMinimap.tsx`](../src/client/components/MazeMinimap.tsx) 专注渲染真实迷宫地形、轨迹与战斗状态（技能就绪时叠加即时的骑士盾击范围光环 / 掘进者前方薄墙十字准星，绝不剧透未知地点）。
  - **战术重设计技能、条件保留与状态判定（`arsenal.ts` & `engine.ts`）**：在 `TACTICAL_REDESIGN > 0` 下，[`arsenal.ts`](../src/shared/arsenal.ts) 锁定 `charges = 1`（禁止自动回充）并统一双英雄移动间隔为 `135ms`；通过 `isHunterVisible`、`hunterWalkDistance`、`adjacentCrackedWall` 与 `frontVisibleMud` 判定前提——骑士 `Space` 仅对**视野内可见、正在蓄力且路径 ≤ 3 步**的猎手触发击退 2 格+眩晕 `1200ms`，掘进者 `Space` 对相邻且对面无怪的 `crackedWalls` 直接穿墙（无需先撞墙），`[E]` 仅对可见 ≤ 4 步猎手眩晕 `1000ms` 且 `clearHunterAttack` 设置 `refundCharge: !run.rules.TACTICAL_REDESIGN`；未满足前提时 `abilityHint` 告知玩家并完整保留充能/弹药；`engine.ts` 的 `trigger()` 保留满槽未拾取补给，仅在 `cell.kind === 'path'` 时写入 `run.visited`，[`settlement.ts`](../src/server/game/settlement.ts) 仅统计原始路格。

### 3. 猎手追击引擎、首击反应窗与高精度时间片（`src/shared/engine.ts` & `hunter.ts`）
- **确定性 `800ms` 首击反应窗（`attackResolveAt`）**：`hunterSpecial` 在第一次生成覆盖 `run.player` 的攻击预警且 `!kit.firstThreatTelegraphUsed` 时设置 `attackResolveAt = run.timeMs + 800`；`advanceRun` 在精确经过 `attackResolveAt` 时停顿并触发结算，同时保持单步帧推进与大跨度时间推进完全一致。
- **整型进度累加防漂移**：`advanceRun(run, timeMs)` 以 `beat = base * enraged` 作为单拍满值，处于常态时每毫秒累加 `enraged`，处于狂暴时每毫秒累加 `base`。当玩家拾取遗物永久改变 `hunterPaces(run)` 时，按新旧 `beat` 比例等比折算当前已累计的 `monsterProgress`，既保留半拍进度又确保客户端增量帧推进与服务端整段回放完全同值。
- **猎手四态 AI（`hunterStep`）**：
  - `sees || hears || distance <= 1` 进入追击，触发满足条件（看到玩家、听到连续两步轨迹或触发诅咒信标）时计算 `interception(...)` 前瞻 **2–6 步** 找最近分岔口进入 `cutoff` 截击状态（跳过 1 拍停顿预兆）。
  - 找不到玩家时回溯 `lastKnown` 或附近度数 `>= 3` 的路口巡逻（`search`）。
  - 非狂暴期连续施压满 `HUNTER_PRESSURE_BEATS` 拍后（`2026-12-03` 为 `6` 拍，`2026-12-08` 提升至 `10` 拍，步频倍率 `HUNTER_PACE_PERCENT = 64`）才切入 `recover` 停顿 1 拍。
  - Apex 专精策略：解锁出口后 `Lion` 使用 `0.62 * d(player) + 0.38 * d(exit)` 的卡位函数守门；`Tiger` 在无视线时给照亮格加 `2.5` 权重的惩罚，主动绕行黑影走廊。

---

## 五、客户端渲染、Game Feel 与音频设计

### 1. Game Feel 细节（`effects.ts`、`paint.ts`、`synth.ts`、`game.tsx`）
- **平方创伤震屏**：`VisualEffects.kick()` 累加 `trauma`，每帧线性衰减后按 `trauma²` 计算水平/垂直随机抖动偏移，轻碰撞细腻、重击有冲击力（尊重 `reduced` 减弱动态偏好）。
- **视觉顿帧（Hitstop）与受击闪白**：`block` / `interrupt` / `breach` / `crash` / `expose` / `unlocked` / `cursed` / `caught` 触发 55–75ms `effectiveTime` 短暂定格及对应角色纯色高光闪烁（`flashActor`），结束瞬间留有 `460ms` 冲击定格再切入战报，强化高光操作与生死瞬间反馈。
- **镜头缩放冲击（Zoom Punch）与速度线**：[`effects.ts`](../src/client/renderer/effects.ts) 与 [`model.ts`](../src/client/renderer/model.ts) 的 `stepZoomPunch` 对弹反/打断/破墙/诅咒/门锁开启/抓捕触发短暂缩放推镜（上限 `+11%`，`dt` 钳制 `0.1s`）；疾跑、肾上腺素、`combo >= 3` 或狂热追逃期间在画布外沿渲染 16 道径向速度线（低动态模式下自动关闭）。
- **直觉玩法引导（无剧透原则 / Non-Spoiler UX）**：禁止任何揭示未探区域、道具坐标或精确剩余步数的辅助标牌，保持暗黑迷宫紧张感；在 [`Entrance.tsx`](../src/client/components/Entrance.tsx) 增加 3 步核心循环速览与 **How to play** 弹窗入口，在 [`game.tsx`](../src/client/game.tsx) 将右侧引导区与共享 `Field Guide / Paused` 弹窗聚焦于**阶段规则与反制教学**，并在 [`paint.ts`](../src/client/renderer/paint.ts) 中仅于猎手蓄力、猎手苏醒与出口解锁瞬间触发顶部战斗对策呼告。
- **动态镜头与形变**：按玩家最后移动方向平滑阻尼偏移至最多 `0.26` 格前瞻视野；玩家步进/撞墙时带挤压拉伸与微弱呼吸起伏；猎手 `run.kit?.attack` 蓄力未冻结时产生缩放前摇脉冲；视野周围漂浮 12 粒随时间轻摆的火把浮尘光斑。
- **音频防连发机械感与冲击增强**：[`MazeAudio`](../src/client/audio/synth.ts) 对 footsteps / wall bump / hunter steps 施加随机音高（`±6%`）与音量（`±8%`）微扰动，为骑士与掘进者定制独立 `skill` 音色，在弹反/破墙/打断等高光时刻叠加次低音冲击重音、强化近距离心跳与狂热加速背景乐。解码加载 `foley.wav` 前自动使用 Jfxr 风格方波与 Web Audio 程序化环境音（[`ambient.ts`](../src/client/audio/ambient.ts) + [`ambient-score.ts`](../src/client/audio/ambient-score.ts)）兜底。
- **16×16 离屏预烘焙像素道具、路标与裂纹墙（[`sprites.ts`](../src/client/renderer/sprites.ts) & [`paint.ts`](../src/client/renderer/paint.ts)）**：对三阶宝箱、2 帧炼金照明提灯、2 帧闪电水晶、2 帧冒泡紫泥，以及 **`signLantern` / `signMud` 入口路标与 `crackedWall` 裂纹薄墙** 采用像素矩阵离屏烘焙；猎手蓄力格绘制实线**斜线阴影填充（`///`）**、描边及固定区文本标签，同时在适当时机叠加骑士就绪圈与 `[Q]` 烧泥准星。
- **步数同箱比较、复盘诊断与 360px 触控合规**：[`storage.ts`](../src/client/storage.ts) 与 [`Results.tsx`](../src/client/components/Results.tsx) 持久化并展示按宝箱数分组的个人最少步数（`bestByRelics`）与事件驱动的 `redesignDebrief` 复盘建议；[`AbilityBar`](../src/client/components/Loadout.tsx) 保持弹药/充能 > 0 时的 `Space`/`E` 可点交互，[`index.css`](../src/client/index.css) 确保 `360px` 视口下 `.direction` 与 `.ability-button` 不小于 **`44×44` px**。
- **140ms 技能输入缓冲**：`game.tsx` 中若玩家在 `skill` 剩余 `<= 140ms` 冷却时提前按下技能，会缓存至 `queuedAbility` 并按冷却差值定时期满自动触发。

---

## 六、HTTP API 契约与 Redis 数据模型

路由定义于 [`src/server/routes/game.ts`](../src/server/routes/game.ts)，挂在 `/api` 下；目前 `api.ts` 未注入 `canPlay` 访问锁，面向登录玩家与游客开放。

| 端点 | 方法 | 鉴权要求 | 核心请求 / 参数 | 响应与关键校验 |
| --- | --- | --- | --- | --- |
| `/api/daily` | `GET` | 公开 | 无 | 当日 `dateKey`、首局逃脱率 `dailyStats`、`leaderboard`（Top 5）与当前玩家状态 |
| `/api/run/start` | `POST` | 公开 | `{ dateKey, clientRunId, runner? }` | 未登录返回 `{ mode: 'practice', runId: null }`；已登录用 `clientRunId` 幂等认领首局 (`first`) 或重开 (`replay`)，并绑定所选 `runner` |
| `/api/complete` | `POST` | 需登录 | `{ dateKey, runId, steps, relics, timeMs, actions? }` | 宽限期内幂等结算逃脱：完整重演 `actions` 核对步数/遗物/用时/结局/风格分，写入首局统计与排行榜并返回回执与排名 |
| `/api/death` | `POST` | 需登录 | 同上 + `{ x, y }` | 宽限期内幂等结算被捕：重演核对坐标与结局为 `caught`，若为首局则累加当日尝试次数 `attempts` |

### Redis Key 命名（[`store.ts`](../src/server/game/store.ts) / `daily.ts`）
- 每日共享维度（TTL 30 天，`dailyExpiration` / `dailyTtl`）：
  - `pbr:daily:{date}:meta`、`lb`（ZSET）、`lb_detail`（HASH）
  - `pbr:daily:{date}:user:{userId}`：记录首局 `firstRunId` / `firstRunOutcome`
- 玩家跨日连胜历史（持久化）：`pbr:user:{userId}:wins`（HASH，存储获胜日期）、`pbr:user:{userId}:stats`（HASH，存储 `streak`、`bestStreak`、`asOf`）
- 单局幂等与重放记录（TTL = 当日 + 10 分钟宽限期 + 1 天，`runExpiration`）：`pbr:run:{userId}:{date}:{clientRunId}`

---

## 七、构建优化、离线单文件机制与许可合规

### 1. 包体积优化工程细节
- **无 Tailwind 构建负担**：在 [`vite.config.ts`](../vite.config.ts) 移除了 `@tailwindcss/vite`，在 [`src/client/index.css`](../src/client/index.css) 仅保留必需的 30 余行 CSS Reset 与 `.h-full`，大幅缩减客户端 CSS 体积。
- **关闭冗余 Sourcemap**：`devvit({ client: { build: { sourcemap: false } }, server: { build: { sourcemap: false } } })` 彻底消除了 `dist/server/index.cjs.map`。
- **PNG 无损压缩**：`src/client/assets/{actors,stone,runner,gatehouse}.png` 经无损调色盘/滤波重压缩，解码 RGBA 像素与原图逐像素等价。
- **关键陷阱（Vite 8 LightningCSS）**：Vite 8 默认 CSS 压缩器会剥离非文件头位置的 `/*! ... */` 注释。因此所有第三方版权与许可证头注释（含 `Gatehouse Pixel`/`Press Start 2P`、`DawnLike`、`Pixelarticons`、`Jfxr`、`NES.css`、`Animate.css`）**必须统一置于 [`src/client/index.css`](../src/client/index.css) 第 1 行 `@import './nes-components.css';` 之前**，才能随 `dist/client/Entrance.css` 与离线包共同保留。

### 2. 点开即玩单文件 HTML 构建（`tools/standalone/`）
执行 `npm run build:standalone` 调用 [`tools/standalone/build.mjs`](../tools/standalone/build.mjs)：
1. 以 [`tools/standalone/main.tsx`](../tools/standalone/main.tsx) 为入口，按顺序导入 `local-api.ts` 后挂载 `../../src/client/game.tsx`。
2. 自定义 Vite 插件将 `?url` 静态资源（例如 `foley.wav`）内联为 `data:...;base64,` URI，`assetsInlineLimit` 设为 `1 MB`。
3. 使用别名将 `@devvit/web/client` 重定向到 [`devvit-shim.ts`](../tools/standalone/devvit-shim.ts)（实现 DOM 轻提示 `showToast` 与 `window.open` 跳转）。
4. [`local-api.ts`](../tools/standalone/local-api.ts) 劫持 `window.fetch`：
   - 拦截 `data:` URI 直接构造二进制 `Response`，解决部分浏览器 `file://` 下 `fetch('data:...')` 报错问题；
   - 拦截 `/api/*`，在浏览器本地直接调用 `generateMaze`、`replayActions`、`scoreRun` 完成每日迷宫、回放防作弊与排行逻辑并写入 `localStorage`（key `pbr:standalone:store:v1`）；
   - 自动在非安全上下文（`file://`）为 `crypto.randomUUID` 安装基于 `crypto.getRandomValues` 的 RFC 4122 v4 兼容实现。
5. 最终拼接出经典 IIFE `<script>` + 内联 `<style>` 的零外链单文件 [`pitch-black-run.html`](../pitch-black-run.html)。
6. **编译期零开销中文双版本（`__PBR_ZH__` + [`src/client/locale.ts`](../src/client/locale.ts)）**：[`vite.config.ts`](../vite.config.ts) 固定定义 `__PBR_ZH__: false`，配合常量折叠让官方 Devvit 线上包（`dist/client`）**彻底剔除全部中文文本保持纯英文最小体积**；而 [`tools/standalone/build.mjs`](../tools/standalone/build.mjs) 定义 `__PBR_ZH__: true` 并输出 `lang="zh-CN"` 与中文字体回退栈，实现中文完整离线试玩版。

---

## 八、常用开发命令、测试体系与黑客松规范

### 本地命令清单（[`package.json`](../package.json)）

```sh
npm ci                 # 安装依赖（建议 Node 24.18.0，见 .nvmrc）
npm run test:types     # tsc --build 全仓严格类型检查（client + server + shared + standalone）
npm run lint           # ESLint 检查 src/**/*.{ts,tsx}
npm test               # 运行 Node 原生单元测试 suite（目前 69 项全部通过）
npm run build          # 构建 Devvit 双端产物至 dist/client 与 dist/server
npm run build:standalone # 生成离线单文件 pitch-black-run.html
npm run dev            # 启动 Devvit 实时 playtest（需已 devvit login）
```

### 测试覆盖维度（`tests/*.test.ts`）
- **纯内核引擎与规则**：`engine.test.ts`、`loadout.test.ts`、`hunter.test.ts`、`rules.test.ts`、`redesign.test.ts`、`architecture.test.ts`。
- **365 天全量迷宫不变量**：`maze.test.ts`（验证 2026 年全年 365 个 UTC 种子皆可合法生成且具备双开局与无泥潭通路）。
- **客户端状态/输入/渲染/素材**：`client-run.test.ts`、`input.test.ts`、`render-model.test.ts`、`results-client.test.ts`、`session.test.ts`、`assets.test.ts`。
- **服务端契约/并发事务/幂等/权限**：`settlement.test.ts`、`private-playtest.test.ts`、`share.test.ts`。

### 第三方许可与提交前检查提醒
- 所有修改或再分发的第三方美术/字体/音效/代码片段已在 [`docs/credits.md`](./credits.md) 与 [`docs/licenses/`](./licenses/) 中留存完整授权说明（尤其注意 DawnLike v1.81 的 **CC BY 4.0** 署名及无担保声明、Press Start 2P 衍生字体必须改名 `Gatehouse Pixel` 规避 **SIL OFL 1.1** 保留字体名要求）。
- 若参与禁止提前公开审核的黑客松赛事，请仅用于比赛指定渠道代码仓库 / Playtest 演示贴提交，**暂勿在竞赛冻结期内执行公开 App Review 发布流程**（仅用 `devvit upload` 更新私有或比赛版本）。

---

## 九、权威游戏开发与设计手册对标

本项目在架构演进与细节打磨阶段系统对照了业界公认的四类权威工程与设计资料，关键落地项对照如下：

| 权威资料 | 核心工程/设计原则 | 本项目对应实现 |
| --- | --- | --- |
| **Robert Nystrom《Game Programming Patterns》** | **Game Loop / Update Method / Strategy / State / Facade / 固定容量池（Object Pool 思想）** | `src/shared/engine.ts` 状态机与 `src/client/renderer/paint.ts` 外观层；`RUNNER_STRATEGIES` / `RELIC_STRATEGIES` / `HUNTER_*_STRATEGIES` 策略表；[`model.ts`](../src/client/renderer/model.ts) 与 [`effects.ts`](../src/client/renderer/effects.ts) 通过 `VFX_CAPS` 对粒子（`particles: 96`）、飘字（`16`）、光环（`12`）与残影（`16`）设硬上限防止连招爆炸时内存/绘制尖峰 |
| **Glenn Fiedler《Fix Your Timestep!》** | **确定性步进与防“死亡螺旋”（`dt` 钳制）** | 逻辑时钟在 `advanceRun` 中用 `beat = base * enraged` 整型节拍精确累加，前后端逐毫秒结果零误差；视觉层的 [`decayTraumaLevel`](../src/client/renderer/model.ts) 与镜头阻尼 `dt` 均钳制至 `<= 0.1s`，切屏或长暂停恢复不跳变 |
| **Steve Swink《Game Feel》 / Jan Willem Nijman《The Art of Screenshake》 /《Juice It or Lose It》** | **输入缓冲、缩放推镜（Zoom Punch）、速度线、动作前摇、平方震屏、视觉顿帧、音高防机械化** | [`game.tsx`](../src/client/game.tsx) 140ms 技能/移动缓冲与 `460ms` 终局留白；`VisualEffects` 平方 `trauma` 震屏、55–75ms 顿帧、`stepZoomPunch`（上限 `+11%`）、受击高光与 16 道径向速度线；[`MazeAudio`](../src/client/audio/synth.ts) 对脚步/碰撞微调音高音量并叠加次低音冲击重音 |
| **Celia Hodent《The Gamer's Brain》 · Don Norman《The Design of Everyday Things》 · GDC Signposting & Diegetic UI · MDA** | **玩法心智模型清晰、认知减负、无剧透即时事件反馈与压迫节奏曲线** | [`Entrance.tsx`](../src/client/components/Entrance.tsx) 入口 3 步规则条与 `How to play` 规则弹窗；[`game.tsx`](../src/client/game.tsx) 分阶段无剧透规则提示与随时可查的 `Field Guide`；[`paint.ts`](../src/client/renderer/paint.ts) 仅在特技预警/猎手苏醒/解锁出口时触发战斗呼告，保留探索未知感与“4 步先手 → 2 遗物解锁狂热 → 4 遗物常驻狂暴”的体验闭环 |
| **Game Accessibility Guidelines** | **色盲双编码（Color Independence）、随时暂停、减弱动态/低闪光开关、听觉视觉替代、ARIA 辅助** | [`sprites.ts`](../src/client/renderer/sprites.ts) 为三阶宝箱（黄金圆/祝福菱星 `◆`/诅咒双角 `✕`）增加独立非色彩形状；[`game.tsx`](../src/client/game.tsx) 支持 **`P`/`Esc` 随时暂停**并在暂停菜单内置 **`Motion: Low Flash`** 开关（持久化至 `localStorage` key `pbr:prefs:reducedMotion`，叠加系统 `prefers-reduced-motion`）；静音时边缘红光雷达仍保持脉冲提示；状态与提示配备 `aria-live` 与 `aria-pressed` |
