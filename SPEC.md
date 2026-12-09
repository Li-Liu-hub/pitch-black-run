# PITCH BLACK RUN · 工程开发规格

版本 1.4 · 2026-11-29 · Devvit 应用名 `pitch-black-run`

本文是游戏规则、接口和验收的共同依据。目录中的官方 React 样例用于验证开发环境。游戏功能的完成以第 8 节的验收结果为准。

私有试玩期间，线上 API 只接受 `r/pitch_black_run_dev` 版主和获批成员的 Reddit 登录身份。其他身份收到 403，内嵌和展开入口显示私有试玩提示。下文的访客练习规则描述游戏逻辑，私有构建的访问检查先于这些规则。

## 1. 一局游戏与平台范围

每天 UTC 00:00 更换一张迷宫。所有版块用同一日期生成相同地图。**同一 subreddit 安装内**的所有游戏帖子共享首局逃脱率和排行榜。玩家能辨认道路，靠近盲格才获得线索。第四次有效移动后怪兽出现。玩家可以直接找出口，也可以绕路收集宝箱。

每名已登录玩家在一个版块每天有一次首局。首局决定社区统计、首局奖励和连胜，当天随后可以无限重玩同一张图并刷新个人最高分。访客可以完整游玩、重开和分享。线上构建界面与战绩卡使用英文，离线单文件包（`pitch-black-run.html`）通过 `__PBR_ZH__` 提供简体中文版。

采用 Devvit Web、React 模板、Canvas 2D、CSS、内联 SVG 和原生 Web Audio。玩家可选择 **Knight（铁壁骑士）** 或 **Delver（爆破掘进者）**，第四步出现的怪兽随机选用狼、狮子或老虎。同一局刷新时沿用角色组合，旧存档中的兼容跑者按对应关系映射。Canvas 使用随构建打包的开源像素精灵和砖块。Web Audio 混合本地声音采样、合成提示音和环境音乐。界面采用复古组件基础，加入暗红预警和恐怖元素，素材来源和授权记录在仓库文档。分享卡中的 Unicode Emoji 是文本。使用 Devvit 内置 Redis 和官方 SDK，不引入外部数据库、游戏引擎或 Devvit Blocks。

## 2. 运行方式与代码归属

| 位置 | 职责 |
| --- | --- |
| `devvit.json`、`package.json`、锁文件、Vite 配置 | 沿用官方脚手架的应用名、构建、帖子入口、安装和开发命令。保留模板创建可玩帖子的菜单与安装触发器。 |
| `src/shared/types.ts`、`constants.ts` | 共享数据、游戏数值、几何尺寸、色板和时间单位。 |
| `src/shared/prng.ts`、`maze.ts` | 日期种子、洗牌、挖通迷宫、BFS 和事件分布。 |
| `src/shared/engine.ts`、`share.ts` | 处理有效输入和时间推进，生成计分与防剧透战绩。共享模块没有 DOM、Node 或 Devvit 运行时依赖，不自行读取时钟或随机源。 |
| `src/server/` | 复用模板的 Hono 路由，在 `/api` 下接入游戏。分离 Redis 存取与请求校验，按安装的 `@devvit/web/server` 类型调用 SDK。 |
| `src/client/` | 帖子预览和展开游戏两个入口。游戏入口管理 `title → playing → result`、输入、Canvas、音频、HUD 与结算页。 |
| `tests/` | 使用 Node 内置测试器执行游戏规则和服务端契约测试。模板自带测试仍由项目测试命令覆盖。 |

调平衡时，在 `src/shared/constants.ts` 集中修改玩家移动间隔、怪兽节拍、随机事件的数量与效果和地图边长。以下表格给出首轮试玩的默认值，现行 `2026-12-08` 版本在此基础上通过 `EDITIONS` 启用 `17×17` 房间图、智能分区布点（`SMART_LOOT_PLACEMENT: 1`）、战术重设计（`TACTICAL_REDESIGN: 1`，关闭旧 `ACTION_OVERHAUL: 0`）与 `HUNTER_PACE_PERCENT = 64`、`HUNTER_PRESSURE_BEATS = 10` 高压猎手步频；`2026-11-29` 至 `2026-12-03` 历史日图规则保持冻结不变。生成器、引擎、渲染和结算校验读取同一套参数，完整设计见 [战术重设计文档](docs/redesign/README.md)。同一 UTC 日的地图和规则固定，线上新参数从指定的下一张日图生效。跨午夜的结算继续使用开局日期对应的参数，死亡坐标始终对应原来的道路。

帖子内嵌页显示地牢封面、日期、社区首局逃脱率和 `ENTER THE DARK`。用户点击按钮时同步调用 Devvit 的 `requestExpandedMode` 进入游戏。内嵌页只处理点击，让 Reddit 信息流自然滚动。桌面键盘、手机滑动、拦截画布手势和完整音效属于展开页。展开页须能独立读取当日数据，不依赖内嵌页的 React 内存。进入后第一次有效移动开始计时。

## 3. 地图与每日确定性

| 常量 | 试玩默认值 | 含义 |
| --- | ---: | --- |
| `MAZE_SIZE` / `VIEWPORT_TILES` | 17 / 9 | 含外圈墙的地图边长 / 镜头边长 |
| `MAZE_ROOMS` | 3 | 房间数量，房间可为 3×3、5×3 或 3×5 |
| `LOOP_BRAID_RATIO` | 0.22 | 按内部候选墙数量算出新增捷径上限 |
| `EXIT_MIN_DIST` / `EXIT_MAX_DIST` | 19 / 24 | 起点到出口的最短步数 |
| `RELIC_COUNT` / `MUD_COUNT` / `FLARE_COUNT` / `STUN_COUNT` | 5 / 4 / 3 / 2 | 各类事件的布点数量，另有唯一出口 |
| `MIN_OFF_ROUTE_RELICS` | 3 | 最短逃生路线之外的宝箱下限，取值不超过 `RELIC_COUNT` |

坐标原点位于左上，访问顺序为 `grid[y][x]`。每日地图是不可变模板，每局单独记录已消耗事件和足迹。共享类型约定如下。

```ts
type Coord = Readonly<{ x: number; y: number }>;
type CellKind = 'wall' | 'path';
type EventType = 'none' | 'exit' | 'relic' | 'mud' | 'flare' | 'stun';
type SignKind = 'lantern' | 'mud';
type MazeCell = Readonly<Coord & { kind: CellKind; event: EventType }>;
type RunStatus = 'idle' | 'playing' | 'escaped' | 'caught';
type RunMode = 'first' | 'replay' | 'practice';

type DailyMaze = Readonly<{
  dateKey: string;
  size: number;
  grid: ReadonlyArray<ReadonlyArray<MazeCell>>;
  start: Coord;
  exit: Coord;
  optimalSteps: number;
  totalRelics: number;
  signs?: Readonly<Record<string, SignKind>>;
  crackedWalls?: readonly string[];
}>;
```

1. 用 FNV-1a 32 位哈希处理 UTF-8 字符串 `pitch-black-run:${dateKey}`。初值为 `0x811c9dc5`，每字节异或后用 `Math.imul` 乘 `0x01000193` 并转无符号。以该结果初始化 mulberry32。日期格式为 UTC `YYYY-MM-DD`。地图生成使用同一条随机数序列。
2. 固定起点为 `(1,1)`。截至 2026-11-28 UTC 使用递归回溯，11 月 29 日使用 [Growing Tree](https://github.com/jamis/csmazes/blob/master/src/algorithms/growing_tree.coffee)，按 60% 最新节点及 40% 均匀随机节点选择。2026-11-30 UTC 起先放置互不相接的房间，再打乱奇数格之间的边，以 Kruskal 的连通判定连接房间和走廊。BFS 平局顺序为北、东、南、西。
3. 候选内部墙的两个对面须为通路，另两个方向须为墙。旧日图按固定比例随机打通。房间日图每次打通前计算两侧的现有距离，至少相隔 8 步才开墙。外围墙始终封闭。
4. 房间日图的起点有向东、向南两条出路。出口最短距离在指定范围内，两条路线从不同起步方向分别到达出口，长度相差最多 8 步，每条路线至少有 5 个独有格。找不到出口时在同一 PRNG 上继续生成，最多 24 次。房间日图保留一条没有泥潭的最短路线。
5. 所有道具和泥潭占不同通路格，排除起点、出口以及距起点 BFS 距离 ≤ 2 的格子。至少 `MIN_OFF_ROUTE_RELICS` 个宝箱位于所有最短逃生路线之外，判据为该格到起点和出口的 BFS 距离之和大于 `optimalSteps`。优先使用这些格子的死胡同或岔路。泥潭不得连续占据同一窄走廊内的相邻格，具体判据为相邻的两个通路度数均 ≤ 2 的格子不能同时是泥潭。
6. 放置顺序为宝箱、泥潭、照明弹、闪光弹。每类在稳定顺序的候选池内洗牌后取格。泥潭若贪心取格不足则按同一候选顺序回溯补足。保证四类数量固定，禁止在不同客户端依赖系统时间碰运气重生成。

## 4. 怪兽、时钟与计分

| 常量 | 试玩默认值 | 触发结果 |
| --- | ---: | --- |
| `MONSTER_SPAWN_STEP` | 4 步 | 前三步安全，第四步结束后刷怪 |
| `MONSTER_BASE_TICK_MS` / `MONSTER_ENRAGE_TICK_MS` | 650 / 480 ms | 正常和狂暴的决策节拍 |
| `HUNTER_SIGHT_TILES` / `HUNTER_HEARING_TILES` | 8 / 5 | 视线格数及普通脚步的路径距离 |
| `HUNTER_PRESSURE_BEATS` | 5 | 默认连续施压的拍数 |
| `MONSTER_ENRAGE_DURATION_MS` | 4000 ms | 宝箱引发狂暴 |
| `STUN_DURATION_MS` / `FLARE_DURATION_MS` | 2500 / 3000 ms | 定身怪兽 / 照亮事件 |
| `MUD_LOCK_MS` / `MOVE_COOLDOWN_MS` | 800 / 110 ms | 泥潭硬直 / 两次有效移动间隔 |
| `FLARE_RADIUS_TILES` / `MUD_EXTRA_STEPS` | 3 格 / 1 步 | 照明弹的最大曼哈顿视距 / 泥潭触发怪兽额外前进的步数 |
| `HEARTBEAT_WARN_DIST` | ≤ 3 | 按 BFS 距离触发心跳和暗红边缘 |

- 只有成功走入正交通路才加一步。撞墙、锁定期间输入和冷却期间输入均不消耗步数。第一步时游戏时钟为 0。客户端向纯引擎传入单调的有效游玩时间。展开页切到后台时暂停时钟、节拍、效果和声音，返回后从原进度继续。
- 同一时刻先结算已到点的怪兽节拍，再处理玩家移动。移动入格先判定与现有怪兽碰撞，再处理出口或该格事件，最后判断是否应刷怪。任一终局立即停止计时、输入和后续事件。
- 默认从起点刷怪。若此时玩家到起点的曼哈顿距离 < 2，改选距玩家 BFS 恰为 3 的通路格，优先选已走过的格子，同优先级按固定 BFS 顺序取第一格。原地生成不消耗追击节拍。
- 截至 2026-11-29 UTC，怪兽在每一拍沿 BFS 最短路追玩家。2026-11-30 UTC 起，怪兽沿无墙遮挡的视线或在路径距离内听到的脚步定位玩家。湿泥和宝箱的声音可被听得更远。失去线索后先去最后感知到的位置，再搜附近路口。
- 怪兽看到移动或连续听到脚步时，可预测玩家前方的路口，沿另一条路线截路。截路先预警一拍，再向标记的路口移动，最多跟进六拍。怪兽接近玩家、到达标记或承诺时间结束时重新决策。连续施压达到上限后会停一拍回气，已开始的截路可执行至结束，狂暴期间跳过回气。
- 怪兽追到玩家立即 `caught`。正常与狂暴切换时保留本拍完成比例。定身冻结节拍和怪兽决策，解冻后继续。其他限时效果随有效游戏时钟流逝。
- 每格道具或泥潭每局触发一次。**relic** 累加宝箱并把狂暴截止延至 `max(旧截止, now + MONSTER_ENRAGE_DURATION_MS)`。**stun** 以同样方式使用 `STUN_DURATION_MS` 延长定身。**flare** 以玩家为中心照亮曼哈顿半径 `FLARE_RADIUS_TILES` 内视线可及的地形和剩余事件，持续 `FLARE_DURATION_MS`，墙体阻挡照明。刷怪前获得的增益在剩余有效期内继续生效。
- **mud** 锁住玩家 `MUD_LOCK_MS`。若入格前怪兽已存在且未定身，立即额外前进 `MUD_EXTRA_STEPS` 步，每步都检查碰撞，保留常规节拍进度。因此第四步踩泥会先硬直再刷怪，第六步踩泥可能当场被抓。**exit** 在玩家存活入格时立即 `escaped`。

通关由服务端按同一个纯函数计分。

```text
score = 1000 + relics × 150 + max(0, 600 − floor(timeMs / 100)) + firstRunBonus
firstRunBonus = 200 for the first run, otherwise 0
```

死亡得 0 分。首局以 28.4 秒携带 3 个宝箱逃脱得 **1,966** 分，同样成绩的重开为 **1,766** 分。只有已登录的通关成绩进入当天榜单，每人保留最高分；同一玩家平分保留原纪录。Top 5 按分数降序，玩家间平分使用 Redis 排名顺序，返回名次按 1 起算。

### 4.1 角色、补给与怪物技能（2026-12-08 战术重设计体系）

开局前在 **Knight（铁壁骑士）** 与 **Delver（爆破掘进者）** 中择一。空格释放主动技能，Q 使用照明弹，E 使用闪光弹；桌面与 `360px` 触屏均可直接点击相应按钮（按钮最小保持 `44×44` px 触控目标）。现行 `2026-12-08` 战术重设计版本（`TACTICAL_REDESIGN: 1`）中，两位角色基础移动冷却统一为 **`135ms`**，**每局初始拥有 `1` 层主动技能充能且不自动回充**，同时 `MONSTER_ENRAGE_DURATION_MS = 5000`、`FLARE_DURATION_MS = 4500`、`FLARE_RADIUS_TILES = 6`、`STUN_DURATION_MS = 1000`、`MUD_LOCK_MS = 450`，不生成 `relicTiers`。

| 角色 | 基础步频 | 主动技能（`Space`，限 1 层/局，条件不满足保留充能） |
| --- | --- | --- |
| 骑士（`knight`） | `135ms` | **Shield Bash（盾击）**：当存在视野内可见、正在蓄力、且沿可行路径 **≤ 3 步** 的猎手时生效，将其**击退 2 格并眩晕 `1200ms`** |
| 掘进者（`delver`） | `135ms` | **Drill Wall（钻墙）**：站在**裂纹薄墙（`crackedWalls`）**旁且对面落点可行、无怪兽时，一键**钻穿薄墙跃入对面通道**（无需先撞墙） |

- **路标与道具规则**：迷宫开局双岔路口附带确定性导览路标 `signs`（`lantern` 与 `mud`），提示照明路线与泥潭路线；**照明弹（`Q`）** 持续 `4500ms`、扩大半径至 `6` 格视野并焚毁玩家正前方 **≤ 2 格内的首个可见毒泥**；**闪光弹（`E`）** 需存在视野内可见且沿可行路径 **≤ 4 步** 的猎手，触发 `1000ms` 眩晕且**不返还英雄技能充能**；`Space`/`E` 在条件未满足时保持可点状态并在 HUD 给出 `abilityHint`（保留充能与弹药）；若对应槽位已满，踩到地面 `flare`/`stun` 补给时保留在原地不消耗。
- **双向泥潭与首击反应窗**：玩家踩泥锁住 `450ms`；猎手踩上未触发毒泥将被原地定身 `1200ms`。每日怪物按 UTC 日期在狼、狮、虎之间轮换，蓄力攻击格使用高亮**斜线阴影填充（`///`）**与边框标签绘制；**首次覆盖玩家的攻击预警强制保留 `800ms` 反应窗口（`attackResolveAt`）**，以便玩家侧移闪避、施放 `[E]` 闪光弹或骑士 `Space` 盾击反制。（`2026-12-03` Apex 等历史日图继续沿用各自冻结规则与三阶宝箱。）

## 5. 首局、持久化与 API

### 5.1 首局归属

第一次有效移动时客户端生成本局唯一的 `clientRunId` 并请求开局。服务端用受信任的 Reddit 用户 ID、安装版块和服务器 UTC 日期原子地认领首局，用户名仅用于展示。同一 `clientRunId` 重试取得同一开局结果，第二个独立标签页获得重开资格。刷新应尽量从当前标签页的会话快照恢复同一局；丢失快照后新开的局按重开处理。

开局日期对整局固定。已经开局的玩家可在次日 UTC 00:10 前按原日期结算；超过窗口可在本地看结果，刷新后进入新日期。已写入的结果在幂等记录保留期内先查回执再判断跨日。访客不写社区计数、首局、榜单和连胜，界面使用 `Practice`。网络重试复用原请求 ID，只有服务端确认的在线成绩才能对外标为上榜。

`attempts` 是**已完成结算的首局数**，`escapes` 是其中的逃脱数。只打开帖子、未走第一步或中途退出不进入分母。只有连日首局逃脱才延续 `streak`。当天首局被抓则当前连胜为 0，重开通关仍可上榜。尚未结算当天首局时显示截至昨天的连续逃脱天数；中间缺一天会中断。跨午夜补交以游戏日期顺序归算。

### 5.2 Redis 记录

数据保存在 Reddit 托管的 Devvit Redis，由 `src/server/` 通过 `@devvit/web/server` 读写。玩家退出或换设备后，同一账号能在同一版块继续读取已保存的数据。同一版块不同帖子共用这个安装的空间。官方目前给每个未发布应用安装 **100 MB**，已发布应用为 **5 GB**，单次请求上限 **5 MB**。每日地图按日期和参数重新生成，仅存当日统计、榜单和玩家纪录。[Devvit Redis 容量与存储范围](https://developers.reddit.com/docs/capabilities/server/redis)

每日数据按日期分开读取，历史保留期可通过 Redis 的 `expire` 设置，须覆盖跨日结算与重试窗口。跨日使用的连胜纪录单独保存。

下列 key 位于当前 subreddit 的安装命名空间。并发下的首局认领、终局幂等、社区计数、个人最高分和排行榜明细使用 Devvit Redis 支持的事务或等价原子操作。冲突后重读再决定写入。

| Key | 数据 |
| --- | --- |
| `pbr:daily:{dateKey}:meta` | Hash，`attempts`、`escapes` |
| `pbr:daily:{dateKey}:lb` / `pbr:daily:{dateKey}:lb_detail` | 有序集合以用户 ID 为成员、最高分为分值。明细保存展示名、分数、时间、宝箱 |
| `pbr:daily:{dateKey}:user:{userId}` | 首局 ID、首局状态（`firstRunOutcome`） |
| `pbr:run:{userId}:{dateKey}:{clientRunId}` | 开局归属、动作轨迹、终局回执和必要的重试信息，至少保留至次日宽限期结束后的 24 小时 |
| `pbr:user:{userId}:wins` / `pbr:user:{userId}:stats` | 依 UTC 日期记录首局逃脱，维护当前、历史最长连胜。补交前一天的结果不得抹掉次日已有纪录 |

### 5.3 接口契约

服务端从请求上下文取得身份。所有日期是 UTC 的 `YYYY-MM-DD`，时间为毫秒整数。下列结构在相关响应间共用。

```ts
type DailyStats = { attempts: number; escapes: number };
type LeaderboardEntry = { username: string; score: number; timeMs: number; relics: number };
type UserDailyStats = {
  username: string | null;
  streak: number;
  bestStreak: number;
  hasStartedFirstRunToday: boolean;
  hasFinishedFirstRunToday: boolean;
  firstRunOutcome: 'escaped' | 'caught' | null;
  bestScoreToday: number;
};
```

访客的 `username` 为 `null`，首局标记均为 `false`，个人数值为 0。访客开局返回 `mode: 'practice'` 和 `runId: null`，后续只在本机结算。登录玩家获得字符串 `runId`，以该值提交终局。

| 接口 | 请求与成功响应 |
| --- | --- |
| `GET /api/daily` | 返回 `dateKey, dailyStats, leaderboard, user`。只读，无人结算时显示 `No finished runs yet`。 |
| `POST /api/run/start` | 请求 `{dateKey, clientRunId, runner?}`，返回 `{runId, dateKey, mode}`。模式为 `first`、`replay` 或 `practice`。过期日期未曾开局返回 409，客户端重新取当日地图。 |
| `POST /api/death` | 请求 `{runId, dateKey, x, y, steps, relics, timeMs, actions?}`。返回 `outcome, score: 0, isFirstRun, dailyStats, leaderboard, user`。仅首局增加 `attempts`。 |
| `POST /api/complete` | 请求 `{runId, dateKey, steps, relics, timeMs, actions?}`。返回 `outcome, score, isFirstRun, isNewBest, rank, leaderboard, dailyStats, user`。首局同时增加 `attempts` 和 `escapes`。首局和重开均可刷新最高分。 |

开局请求携带 `runner`（`knight` 或 `delver`），终局提交完整 `actions` 日志。每条是 `{direction, timeMs}` 或 `{ability, timeMs}`，技能值为 `skill`、`flare` 或 `flash`。服务端用开局时固定的角色和当日怪物重放日志，验证技能资源、碰撞、终局时间和得分。新版单局在 30 分钟有效游戏时间处结束，旧日图继续使用原请求格式和规则。

- 终局请求校验开局身份、日期归属、有限且非负的整数、`0 ≤ relics ≤ maze.totalRelics` 和基于已走步数的最低用时 `max(0, steps − 1) × MOVE_COOLDOWN_MS`。通关还需 `steps ≥ optimalSteps`。死亡需 `steps ≥ MONSTER_SPAWN_STEP` 且通过合法动作轨迹到达。服务端使用该局配置重算得分。
- 重发同一笔结算返回原回执，相互冲突的终局返回 409，参数错误返回 400。新增计数和最高分更新只执行一次。首局资格与每日统计属于同一版块内的所有帖子。
- 分享卡在客户端用真实触发顺序和服务端确认的分数、首局标记及连胜生成。前后端不用从汇总字段猜测移动或事件顺序。

## 6. 画面、输入与音效

**画布与视口。** 展开页根容器占满视口宽度和动态高度并隐藏内部溢出。顶部显示 UTC 日图、游戏模式、目标进度和静音。计时、步数、宝箱及追击状态在独立面板内，手机将面板放在迷宫下方。按可用宽高绘制正方形画布，适配 devicePixelRatio。默认显示 9×9 格。镜头跟随玩家并限制在地图边界内。高度 380px 的视口也须完整显示结算操作和 Top 5，可压缩间距或改为分栏。

| 用途 | 色彩和表现 |
| --- | --- |
| 背景、墙、道路 | 黑雾底色为 `#050608`。常态绘制照亮视野及探索记忆。超出光照范围的墙、道路、足迹及事件被黑雾遮住。照明弹沿无遮挡的视线扩展范围，到期后立即收回。 |
| 玩家、怪兽 | 跑者和怪兽使用像素动画。怪兽及其地面预警只在照亮的格子里绘制。狂暴扩大暗红光晕，冻结使用蓝色高亮，光晕受视野边界约束。黑暗中的怪兽仍可触发心跳、屏幕边缘预警与近距微弱感知光斑。 |
| 邻格与微光线索 | 视野内使用 16×16 像素精灵绘制遗物宝箱、道具、入口导览路标（`lantern` / `mud`）、裂纹薄墙（`crackedWalls`）与毒泥；`TACTICAL_REDESIGN` 下黑暗中不渲染隔墙遗物微光（旧 `2026-12-03` 历史日图保留远距离色盲编码轮廓）；危险蓄力格以实线**斜线阴影填充（`///`）**、描边与区段标签标注。 |
| 路标与技能预览 | 不渲染任何指向宝箱或出口的方向箭头或位置指针；技能/道具就绪时仅在视野内叠加骑士主动盾击范围提示、掘进者相邻裂纹墙高亮或 `[Q]` 前方烧泥准星。不剧透未探索地点。 |
| 动效 | 移动用缓出插值，默认 100ms，最长不超过对应实体的移动间隔。刷怪、震击和被抓时按创伤等级触发震屏与顿帧。怪距达到预警范围时暗红边缘随心跳脉动，静音时仍能获得视觉预警。 |

桌面用 WASD 或方向键移动，按住按键按移动节拍连续走。方向按钮也可移动，结算页按 R 重开。冷却期间保留最近的一次短输入，撞墙有画面和音效反馈。手机以点格为主，点正交相邻通路，或点一到两格内的同方向区域按主轴移动一步。短滑达到 24 CSS px 也可移动一步。一次指针序列只产生一个输入，滑动结束不再触发点按。只在展开页画布使用 `touch-action: none` 和 `user-select: none`，分享文本允许选择。

`P` / `Esc` 可随时打开暂停与战地指南（Field Guide），期间统一暂停游戏时钟、怪兽与限时效果，支持切换并持久化 `Motion: Low Flash` 护眼开关。

展开页首次可信输入时唤醒 AudioContext。静音状态随浏览器保留，进入暂停或后台时停止声音。玩家脚步在三段 Kenney 采样间轮换，墙、泥潭、宝箱、盾击、破墙和被抓各有独立的采样与合成音效。刷怪用门轴音与低频扫音，近距离的怪兽脚步带左右方位。心跳按 BFS 距离对应节奏，静音时靠暗红边缘视觉预警。所有素材随构建打包，见 [第三方素材](docs/credits.md)。
## 7. 开屏、结算与分享

开屏显示像素地牢入口、跑者、`PITCH BLACK RUN`、UTC 日期、`4 steps head start. Outrun the dark.`、首局逃脱率和 `ENTER THE DARK`。逃脱率用 `Math.round(100 × escapes / attempts)` 取整，例如 `First-run escape rate: 36% (64/180)`。第一次进入展开页时给一句简短操作提示。社区无成绩、访客、保存中或失败均用真实状态文案。

结算展示 `ESCAPED` 或 `CAUGHT IN THE DARK`、最终分数、用时、**总步数**、同宝箱数个人最佳步数对比（`bestByRelics`）、连胜、事件驱动战术复盘提示（`redesignDebrief`）、当日 Top 5，以及 `COPY RESULT` 和 `PLAY AGAIN`。重开重置局内事件、怪兽和所有计时器。玩家自行把战绩粘贴到评论区。

```text
🌑 PITCH BLACK RUN — 2026-12-01
🏃 ESCAPED in 28.4s | 💎 3/5 | 🔥 Streak: 3
⬛🟨⬛🟦⬛🟨⬛⚡⬛🟨⬛🟩
Score: 1,966 (First Run)
```

连续的普通移动合并为一个 ⬛。实际触发的宝箱、照明、定身、泥潭依次映射为 🟨、🟦、⚡、🟪；末格为逃脱 🟩 或被抓 💀。卡片不含方向或坐标。剪贴板优先使用 `navigator.clipboard.writeText`，失败后尝试选区复制并检查返回值。确认成功才提示 `COPIED! PASTE IN COMMENTS`。两种复制都失败时显示可选中的完整文本与 `Select and copy your result.`。

## 8. 开发顺序与验收

1. **纯逻辑。** 对默认配置跑 2026 年全部 365 个 UTC 日期，检查同日确定性、连通性、外墙、出口距离、事件分布和环路，保留典型日图摘要。再用另一组参数改变地图边长、玩家和怪兽速度以及一项事件效果，验证生成、引擎时间边界与服务端最低用时随之改变。保留第四步刷怪、折返、BFS 追逐、碰撞与出口顺序、狂暴、定身、暂停、泥潭和计分的边界用例。
2. **服务端。** 验证并发首局、重复结算、跨日补交、重放防作弊和最高分排行榜。
3. **客户端。** 完成展开游戏、双端输入、音频、结算、复制、暂停战地指南和单文件中文导出。每阶段运行类型检查与对应测试，交付前另跑 lint、生产构建与 Reddit 真机验收。

- [ ] 展开页在桌面及手机 Reddit App 中能完成首次移动、第四步刷怪、逃脱、被抓和重开。浏览器 console 无未捕获异常。
- [ ] 帖子可自然滑过；展开页无页面滚动条，380px 高度仍可操作。低亮度、静音的首次玩家能指出可走的邻格，能察觉怪兽出现。
- [ ] 实测首局和重开分别计分、社区统计只记首局。结果可在桌面和手机复制到评论编辑框；受限环境可选择文本手动复制。
- [ ] 在少于 200 名成员的私有测试版块验证可玩帖子。使用 `devvit upload` 上传私有构建，仅对版主及获批成员开放。
- [ ] 按 Reddit’s Game of the Day Hackathon 准备根目录英文 README、英文功能说明、应用页链接、测试版块链接及可玩帖子直链。可选视频控制在一分钟内。投稿截止为北京时间 **2026-12-09 10:00**。

平台与赛事依据见 [Devvit 入口与交互规范](https://developers.reddit.com/docs/capabilities/server/launch_screen_and_entry_points/view_modes_entry_points)、[Redis 范围与事务](https://developers.reddit.com/docs/capabilities/server/redis)、[官方 React 模板](https://github.com/reddit/devvit-template-react) 和 [赛事规则](https://redditgameofday2026.devpost.com/rules)。
