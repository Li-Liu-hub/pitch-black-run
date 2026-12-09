/* global __PBR_ZH__ */
import type { Cue } from '../shared/arsenal.ts';
import { rulesForDate } from '../shared/constants.ts';
import type { Outcome, TimelineEvent } from '../shared/engine.ts';
import type { HuntMode } from '../shared/hunter.ts';
import {
  HUNTER_KITS,
  type Hunter,
  type Runner,
} from '../shared/loadout.ts';
import { outcomeLabel, shareResult, type DailyGrade } from '../shared/share.ts';
import type { DailyBoon, Direction, RunMode } from '../shared/types.ts';

export const IS_ZH = typeof __PBR_ZH__ !== 'undefined' && __PBR_ZH__ === true;

export function canvasFont(sizePx: number, weight = '900'): string {
  return IS_ZH
    ? `${weight} ${sizePx}px 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', ui-monospace, sans-serif`
    : `${weight} ${sizePx}px ui-monospace, monospace`;
}

const ZH_ACTORS: Record<Runner | Hunter, string> = {
  knight: '铁壁骑士',
  delver: '爆破掘进者',
  wolf: '恐狼',
  lion: '雄狮',
  tiger: '幽虎',
};

export function localizeActorName(actor: Runner | Hunter): string {
  if (IS_ZH) return ZH_ACTORS[actor];
  return actor.charAt(0).toUpperCase() + actor.slice(1);
}

const EN_OVERHAUL_RUNNERS: Record<
  Runner,
  { name: string; skill: string; tag: string; description: string; passive: string }
> = {
  knight: {
    name: 'Knight',
    skill: 'Shield Bash',
    tag: 'Bash & Guard · KB 2',
    description:
      '1 charge: bash any hunter within 3 walk steps (even mid-chase), knocking back 2 tiles, stunning 1.2s & raising a 1.2s guard.',
    passive: 'Refunds nothing on miss — kept until valid target.',
  },
  delver: {
    name: 'Delver',
    skill: 'Drill Wall',
    tag: 'Breach Cracked Wall',
    description:
      '1 charge: drill straight through an adjacent cracked wall (if landing is clear). Open to both sides.',
    passive: 'No charge spent if no cracked wall beside you.',
  },
};

const ZH_RUNNERS: Record<
  Runner,
  { name: string; skill: string; tag: string; description: string; passive: string }
> = {
  knight: {
    name: '铁壁骑士',
    skill: '盾击',
    tag: '盾击格挡 · 击退 2 格',
    description:
      '每局 1 次：对 3 步内的猎手发动盾击（蓄力或贴脸追击皆可），击退 2 格、定身 1.2 秒并开启 1.2 秒护盾。',
    passive: '无有效目标时点击或按空格会保留次数。',
  },
  delver: {
    name: '爆破掘进者',
    skill: '钻墙',
    tag: '凿穿标记裂墙',
    description:
      '每局 1 次：身边有标记裂墙且对面无猎手阻挡时直接凿穿切线；破口对双方永久开放。',
    passive: '无有效裂墙时点击或按空格会保留次数。',
  },
};

export function localizedRunner(runner: Runner) {
  return IS_ZH ? ZH_RUNNERS[runner] : EN_OVERHAUL_RUNNERS[runner];
}

const ZH_HUNTERS: Record<
  Hunter,
  { name: string; skill: string; tell: string }
> = {
  wolf: {
    name: '恐狼',
    skill: '飞扑',
    tell: '高速侧翼包抄——盾击推撞墙壁或侧移躲开扑击均可眩晕猎手！',
  },
  lion: {
    name: '雄狮',
    skill: '战吼',
    tell: '紧盯解锁后的出口——盾击推入泥沼、招架或 [E] 磁暴弹可重创它！',
  },
  tiger: {
    name: '幽虎',
    skill: '暗影伏击',
    tell: '藏在盲区伺机突袭——按 [Q] 烈焰弹照破隐身或直接震飞眩晕！',
  },
};

export function localizedHunter(hunter: Hunter) {
  return IS_ZH ? ZH_HUNTERS[hunter] : HUNTER_KITS[hunter];
}

const EN_OVERHAUL_BOONS: Record<
  DailyBoon,
  { name: string; badge: string; description: string }
> = {
  torch: {
    name: 'Solar Torch',
    badge: 'Solar +1',
    description: 'Permanent +1 torch radius & step over mud to burn it away (+60).',
  },
  windstep: {
    name: 'Gale Boots',
    badge: 'Speed +15%',
    description: 'Permanent +15% faster steps & shorter skill cooldown.',
  },
  frostward: {
    name: 'Frost Aegis',
    badge: 'Frost Aegis',
    description:
      'Negates next lethal hit, roar, or mud & blasts hunter back 2 tiles!',
  },
};

const ZH_BOONS: Record<
  DailyBoon,
  { name: string; badge: string; description: string }
> = {
  torch: {
    name: '烈阳火炬',
    badge: '烈阳 +1',
    description: '本局火把视野永久 +1，踩过紫色毒泥直接焚毁净化（+60）。',
  },
  windstep: {
    name: '疾风战靴',
    badge: '移速 +15%',
    description: '本局步速永久提升 15%，主动技能冷却更短。',
  },
  frostward: {
    name: '极寒冰甲',
    badge: '极寒冰甲',
    description: '自动抵御下一次致命撞击、泥沼或战吼，并震退冻结猎手 2 格！',
  },
};

export function localizedBoon(boon: DailyBoon) {
  return IS_ZH ? ZH_BOONS[boon] : EN_OVERHAUL_BOONS[boon];
}

export const HUD_TEXT = IS_ZH
  ? {
      huntLabels: {
        search: '猎手搜寻中',
        pursuit: '猎手全速追击',
        cutoff: '前方包抄截击',
        recover: '猎手短暂喘息',
      } satisfies Record<HuntMode, string>,
      impactLabels: {
        loot: '遗物到手 · 猎手提速！',
        boon: '获得苍蓝祝福 · 战力进化！',
        cursed: '血咒双倍 ×2 · 全图暴走预警！',
        breach: '轰穿墙壁！+180 · 秘径已开',
        crash: '诱敌撞墙！+150 · 眩晕猎手',
        expose: '烈焰破隐！+200 · 幽虎现形',
        ward: '冰甲护体！+180 · 反震击退',
        unlocked: '逃生门已开启！快冲向绿色出口！',
        sealed: '逃生门上锁中 · 先去拿遗物宝箱',
        flarePack: '补充烈焰弹 [Q]',
        flashPack: '补充磁暴弹 [E]',
        flare: '烈焰焚烧 · 照亮并净泥',
        flash: '磁暴震撼！击退冻结',
        block: '完美招架！+180 · 震退并返还',
        interrupt: '打断大招！+200 · 返还次数',
        dodge: '极限闪避！+120 · 重置冷却',
        resist: '稳步硬抗！+120',
        closeCall: '险象环生！+80',
        roarHit: '战吼震慑',
        bash: '盾击冲击！震飞猎手',
        bogged: '猎手落入毒泥！+150 · 定身 1.2s',
        scorch: '烈焰灼烧猎手！+120',
        shock: '磁暴炸裂！击退 + 狂飙加速',
        purge: '净化毒泥！+60',
      } satisfies Partial<Record<Cue, string>>,
      bonusLabels: {
        INTERRUPTED: '打断大招',
        'FROST WARD': '冰甲反震',
        EXPOSED: '破隐重创',
        PARRIED: '完美弹反',
        'CLOSE CALL': '险象脱身',
        CRASHED: '诱敌撞墙',
        DODGED: '极限闪避',
        UNSTOPPABLE: '稳步硬扛',
        'SHIELD SLAM': '壁咚重击',
        'SHIELD BASH': '盾击震退',
        'DRILL BREACH': '爆破穿墙',
        'SEISMIC HIT': '震地冲击',
        'BOGGED HUNTER': '猎手踩泥',
        SCORCHED: '烈焰灼烧',
        'MUD PURGED': '净化毒泥',
        BREACH: '破墙突围',
      } satisfies Record<string, string>,
      modes: {
        practice: '练习模式',
        replay: '重玩挑战',
        first: '每日首局',
      } satisfies Record<'practice' | 'replay' | 'first', string>,
      attackIncoming: (skill: string) => `${skill} 蓄力预警！立刻反制`,
      locked: '深陷紫泥减速',
      stunned: '猎手眩晕中 · 反击黄金窗',
      danger: '猎手极度迫近！',
      enraged: '猎手狂暴追杀中',
      huntLive: '高能追猎开启',
      headStart: '安全侦察期',
      readyToRun: '整装待发',
      relicFound: '拾取遗物',
      flareLit: '烈焰弹爆发',
      hunterFrozen: '猎手冻结',
    }
  : {
      huntLabels: {
        search: 'Hunter searching',
        pursuit: 'Hunter pursuing',
        cutoff: 'Cut-off ahead',
        recover: 'Hunter recovering',
      } satisfies Record<HuntMode, string>,
      impactLabels: {
        loot: 'Relic claimed · Hunter faster!',
        boon: 'Azure Boon evolved!',
        cursed: 'Cursed ×2 · Hunter alerted!',
        breach: 'WALL BREACHED! +180',
        crash: 'WOLF CRASHED! +150',
        expose: 'TIGER EXPOSED! +200',
        ward: 'FROST AEGIS! +180 · Knockback!',
        unlocked: 'EXIT UNSEALED · RUN FOR GREEN GATE!',
        sealed: 'Exit sealed · Claim relics first',
        flarePack: 'Solar Flare packed [Q]',
        flashPack: 'Shock Bomb packed [E]',
        flare: 'Solar Flare lit',
        flash: 'Shockwave stun',
        block: 'PARRIED! +180 · Knockback & refund',
        interrupt: 'INTERRUPTED! +200 · Charge kept',
        dodge: 'DODGED! +120 · CD reset',
        resist: 'UNSTOPPABLE! +120',
        closeCall: 'CLOSE CALL! +80',
        roarHit: 'Roar stagger',
        bash: 'SHIELD BASH! Knockback!',
        bogged: 'BOGGED HUNTER! +150 · Stunned',
        scorch: 'SCORCHED! +120 · Stunned',
        shock: 'SHOCK BOMB! Knockback + Rush!',
        purge: 'MUD PURGED! +60',
      } satisfies Partial<Record<Cue, string>>,
      bonusLabels: null,
      modes: {
        practice: 'Practice',
        replay: 'Replay',
        first: 'Daily run',
      },
      attackIncoming: (skill: string) => `${skill} incoming!`,
      locked: 'Stuck in mud',
      stunned: 'Hunter stunned',
      danger: 'Hunter close',
      enraged: 'Hunter enraged',
      huntLive: 'Hunt live',
      headStart: 'Head start',
      readyToRun: 'Ready to run',
      relicFound: 'Relic found',
      flareLit: 'Solar Flare lit',
      hunterFrozen: 'Hunter stunned',
    };

export function localizeImpactLabel(cue: Cue): string | undefined {
  const labels: Partial<Record<Cue, string>> = HUD_TEXT.impactLabels;
  return labels[cue];
}

export function localizeBonusLabel(label: string): string {
  if (!HUD_TEXT.bonusLabels) return label;
  const map: Record<string, string> = HUD_TEXT.bonusLabels;
  return map[label] ?? label;
}

export const ENTRANCE_TEXT = IS_ZH
  ? {
      ariaChallenge: '暗黑迷宫逃生每日挑战',
      dailyMaze: '每日随机迷宫',
      starsAria: (count: number) => `今日三星：${count} / 3`,
      wordA: '暗黑',
      wordB: '迷宫',
      wordC: '逃生',
      taglineGoal: (goal: number, steps: number) =>
        `读出眼前路标、用有限道具换时间：拿满 ${goal} 件遗物开门撤离，或再绕路带走第 3 件！（前 ${steps} 步猎手尚未刷新）`,
      taglineLegacy: (steps: number) =>
        `开局安全 ${steps} 步，甩开追猎逃出生天。`,
      rulesAria: '玩法说明',
      rule1Title: (steps: number) => `1. 读路标选线（前 ${steps} 步）`,
      rule1Desc: '火把照见提灯（补给）与泥滴（危险近道）',
      rule2Title: (goal: number) => `2. 带 ${goal} 件遗物开门`,
      rule2Desc: '可立刻撤离，也能冒险多拿一件冲分',
      rule3Title: '3. 1 次技能与 [Q]/[E]',
      rule3Skill: '盾击打断 / 钻标记裂墙',
      rule3Flare: '烈焰探路清首块泥',
      rule3Flash: '磁暴定身 1 秒',
      enterBtn: '进入每日迷宫',
      guideBtn: '规则与机制',
      runnerCaption: '出战角色',
      inputA: 'WASD / 方向键',
      inputB: '点按或滑动',
      creditsTitle:
        '美术：DawnLike v1.81 by DragonDePlatino & DawnBringer (CC BY 4.0 改版) & DungeonTileset II (CC0)；字体：Gatehouse Pixel / Press Start 2P (SIL OFL 1.1)；UI/音效：NES.css, Animate.css, Pixelarticons (MIT), Jfxr (BSD-3-Clause), Kenney RPG Audio & epb9000 (CC0)',
      creditsText:
        'DawnLike by DragonDePlatino & DawnBringer (CC BY 4.0, modified) · Press Start 2P (OFL 1.1)',
    }
  : {
      ariaChallenge: 'Daily challenge',
      dailyMaze: 'Daily maze',
      starsAria: (count: number) => `Daily stars: ${count} of 3`,
      wordA: 'Pitch',
      wordB: 'Black',
      wordC: 'Run',
      taglineGoal: (goal: number, steps: number) =>
        `Read entrance signs, trade finite tools for time, escape with ${goal} relics — or push for more. ${steps} safe steps head start.`,
      taglineLegacy: (steps: number) =>
        `${steps} steps head start. Outrun the dark.`,
      rulesAria: 'How to play',
      rule1Title: (steps: number) => `1. Read Signs (${steps} Steps)`,
      rule1Desc: 'Lantern = supply route · Mud = risky shortcut',
      rule2Title: (goal: number) => `2. Extract ${goal} Relics`,
      rule2Desc: 'Opens the exit gate; greed a 3rd at higher chase pace',
      rule3Title: '3. 1 Skill + Tools',
      rule3Skill: 'Bash / Drill Cracked Wall',
      rule3Flare: 'Flare (4.5s + burn mud)',
      rule3Flash: 'Shock Bomb (1s stun)',
      enterBtn: 'Enter the dark',
      guideBtn: 'How to play',
      runnerCaption: 'Hero',
      inputA: 'WASD / arrows',
      inputB: 'Tap or swipe',
      creditsTitle:
        'Art: DawnLike v1.81 by DragonDePlatino & DawnBringer (CC BY 4.0, modified) & DungeonTileset II (CC0); Font: Gatehouse Pixel / Press Start 2P (SIL OFL 1.1); UI/Audio: NES.css, Animate.css, Pixelarticons (MIT), Jfxr (BSD-3-Clause), Kenney RPG Audio & epb9000 (CC0)',
      creditsText:
        'DawnLike by DragonDePlatino & DawnBringer (CC BY 4.0, modified) · Press Start 2P (OFL 1.1)',
    };

export const LOADOUT_TEXT = IS_ZH
  ? {
      chooseRunnerAria: '选择角色（骑士 / 掘进者）',
      runnersAria: '可选角色',
      azureLabel: '每日机制',
      abilitiesAria: '主动技能与战术道具',
      skillAria: (skill: string, charges: number, max: number) =>
        `${skill}，剩余 ${charges} / ${max} 次`,
      flareTitle:
        '烈焰弹 [Q]：照亮 4.5 秒、半径 6 格（墙挡光），并烧掉正前方 2 格内第一块毒泥。',
      flareName: '烈焰弹',
      flareReadyAria: '释放烈焰弹',
      flareEmptyAria: '烈焰弹已用完（需到空槽后再拾取）',
      flashTitle:
        '磁暴弹 [E]：视野内 4 步可见猎手时触发，打断蓄力并定身 1 秒（无目标时保留）。',
      flashName: '磁暴弹',
      flashReadyAria: '释放磁暴弹',
      flashEmptyAria: '需要到迷宫补给点拾取磁暴弹',
      spaceKey: '空格',
      readyTagBash: '可打断',
      readyTagDrill: '可钻墙',
      readyTagFlash: '可定身',
    }
  : {
      chooseRunnerAria: 'Choose your hero',
      runnersAria: 'Heroes',
      azureLabel: 'Azure Boon Chest',
      abilitiesAria: 'Run abilities',
      skillAria: (skill: string, charges: number, max: number) =>
        `${skill}, ${charges} of ${max} charges`,
      flareTitle:
        'Solar Flare [Q]: Lights 4.5s (6-tile radius, walls block) & burns the first mud within 2 tiles ahead.',
      flareName: 'Flare',
      flareReadyAria: 'Use Solar Flare',
      flareEmptyAria: 'Solar Flare empty',
      flashTitle:
        'Shock Bomb [E]: Interrupts & stuns visible hunter within 4 walk steps for 1s (kept if no target).',
      flashName: 'Shock',
      flashReadyAria: 'Use Shock Bomb',
      flashEmptyAria: 'Pick up Shock Bomb on map first',
      spaceKey: 'Space',
      readyTagBash: 'BASH',
      readyTagDrill: 'DRILL',
      readyTagFlash: 'STUN',
    };

export const GAME_TEXT = IS_ZH
  ? {
      brand: '暗黑迷宫逃生',
      loadingDefault: '正在构建今日迷宫…',
      retry: '重试',
      tryAgain: '重新加载',
      muteAudio: '静音',
      unmuteAudio: '开启音效',
      pauseAria: '暂停与玩法指南',
      pauseTitle: '暂停与玩法指南 [P / Esc]',
      guideAria: '玩法机制指南',
      headStartActive: '猎手追猎中',
      headStartSteps: (remaining: number) =>
        `距离猎手苏醒还剩 ${remaining} 步`,
      timeLabel: '耗时',
      stepsLabel: '步数',
      stepsAria: (steps: number) => `已走步数：${steps}`,
      relicsLabel: '遗物',
      relicsAria: (cur: number, total: number) => `已收集遗物：${cur} / ${total}`,
      comboPrefix: (combo: number) => `连击 ×${combo}`,
      outplayStat: '战斗加分',
      runnerLabel: '英雄',
      badgeHunted: '行踪暴露!',
      badgeFlare: '烈焰视野!',
      badgeRush: '极速狂飙!',
      badgeApex: '巅峰狂暴!',
      dirAria: '方向控制键',
      dirMove: (dir: Direction) =>
        ({
          north: '向上移动',
          east: '向右移动',
          south: '向下移动',
          west: '向左移动',
        })[dir],
      dirKeys: { north: 'W', west: 'A', south: 'S', east: 'D' } satisfies Record<
        Direction,
        string
      >,
      moveHintA: 'WASD / 方向键',
      moveHintB: '点击格子或滑动',
      objCollect: (collected: number, goal: number) =>
        `主线目标：开启 ${collected}/${goal} 个遗物宝箱解锁绿色逃生门`,
      objUnlocked: '逃生门已解锁！冲向绿色出口逃离！',
      objLegacy: '顺着绿色标记找到出口逃离！',
      objSafePill: (left: number) => `安全侦察 ${left} 步`,
      objHuntPill: '猎手追捕中!',
      openingTitle: '每日战术指引',
      openingGoalLine: (goal: number, spawnSteps: number) =>
        `① 拿满 ${goal} 件遗物开门，也可再带一件冲高分（第 ${spawnSteps} 步后猎手出现）`,
      openingSkillLine: (skillName: string) =>
        `② 空格「${skillName}」每局 1 次：条件未满足时保留次数`,
      openingItemLine:
        '③ [Q] 烈焰探路+烧前 2 格首泥 · [E] 定身近处可见蓄力猎手 1 秒 · 满槽时地上补给留原地',
      openingDismiss: '按 WASD / 方向键或点击屏幕立即开始！',
      needVisibleHunterFlash: '需要近处可见猎手（步行 4 格内），磁暴弹已保留',
      needChargingHunterBash: '猎手需在 3 步以内才可发动盾击，次数已保留',
      needAdjacentCrackedWall: '身边需有可通行的标记裂墙，钻墙已保留',
      coachUnlockedApex:
        '出口已开启！可立刻撤离，或承担加速风险再绕进支路带走一件遗物！',
      coachUnlockedLegacy: '寻找绿色出口逃离迷宫',
      coachStart: (spawnSteps: number, relicsNeeded: number) =>
        `观察岔路提灯与泥滴路标 · 拿 ${relicsNeeded} 件遗物开门 · 前 ${spawnSteps} 步安全`,
      coachEarly: (remaining: number) =>
        `猎手还有 ${remaining} 步出现 · [Q] 烧前泥或留到后段`,
      coachHunt: (relicsNeeded: number) =>
        `还需 ${relicsNeeded} 件遗物开门 · 注意地面斜纹预警并规划绕行或反制`,
      guideHeading: '重设计规则速览',
      pauseHeading: '游戏暂停',
      motionLow: '画面：低闪烁（保留斜纹预警）',
      motionStd: '画面：标准特效',
      guideGoal: (spawnSteps: number, goal: number, total: number) =>
        `前 ${spawnSteps} 步安全读路标，拿满 ${goal > 0 ? `${goal} 件` : '遗物'} 解锁绿色出口（全图 ${total} 件，多带可冲击高分与 `,
      guideHunterTitle: (name: string, skill: string) =>
        `今日猎手 · ${name}（${skill}）：`,
      guideControlsTitle: '角色技能与工具',
      guideMove: '移动：',
      guideMoveKeys: 'WASD / 方向键 / 点击或滑动',
      guideSpace: '每局 1 次专精技能（盾击击退≤3步猎手+护盾 / 钻标记裂墙，空放不扣次数）',
      guideTools: '烈焰弹(4.5s 6格+烧前2格首泥) · 磁暴弹(打断≤4步可见猎手定1s，无目标保留)',
      guidePause: '暂停与指南',
      guideItemsTitle: '路标、裂墙与双向陷阱',
      guideGoldChest: '遗物宝箱：解锁出口（第2件开门），每拿 1 件猎手永久提速',
      guideBoonChest: '提灯 / 泥滴路标：火把内实体提示补给分支与泥潭近道',
      guideCursedChest: '标记裂墙：掘进者按空格凿穿，破口本局对玩家与猎手皆开放',
      guideMud: '毒泥（双向）：未踩未烧的泥也会拖住猎手 1.2 秒！满槽补给留原地',
      backBtn: '返回 [Esc]',
      resumeBtn: '继续战斗 [P / Esc]',
      enterDarkBtn: '直接开局',
      restartBtn: '重开本局 [R]',
      switchRunnerBtn: '更换英雄',
      canvasAria: (runnerName: string, hunterName: string | null) =>
        `暗黑迷宫。出战英雄：${runnerName}。${hunterName ? `猎手：${hunterName}。` : ''}使用 WASD、方向键或点击滑动移动。`,
      connectLoadErr: '无法载入今日迷宫挑战，请重试。',
      connectLostErr: '连接中断，请点击重试保存战绩。',
      serviceUnavailable: '游戏服务暂时不可用。',
      requireFinished: '需要完成一局游戏后才能提交成绩。',
      escapeRate: (attempts: number, escapes: number) =>
        attempts
          ? `首局逃脱率：${Math.round((100 * escapes) / attempts)}% (${escapes}/${attempts})`
          : '今日尚无通关记录',
      minimapDefault: '迷宫地图',
    }
  : {
      brand: 'Pitch Black Run',
      loadingDefault: 'Loading daily challenge…',
      retry: 'Retry',
      tryAgain: 'Try again',
      muteAudio: 'Mute audio',
      unmuteAudio: 'Unmute audio',
      pauseAria: 'Pause and guide',
      pauseTitle: 'Pause & guide [P / Esc]',
      guideAria: 'Field guide',
      headStartActive: 'Hunt active',
      headStartSteps: (remaining: number) => `${remaining} moves before the hunt`,
      timeLabel: 'Time',
      stepsLabel: 'Steps',
      stepsAria: (steps: number) => `Steps: ${steps}`,
      relicsLabel: 'Relics',
      relicsAria: (cur: number, total: number) => `Relics: ${cur} of ${total}`,
      comboPrefix: (combo: number) => `Combo ×${combo}`,
      outplayStat: 'Outplay',
      runnerLabel: 'Hero',
      badgeHunted: 'Hunted!',
      badgeFlare: 'Solar Flare',
      badgeRush: 'Overdrive!',
      badgeApex: 'Frenzy!',
      dirAria: 'Direction controls',
      dirMove: (dir: Direction) => `Move ${dir}`,
      dirKeys: { north: 'W', west: 'A', south: 'S', east: 'D' } satisfies Record<
        Direction,
        string
      >,
      moveHintA: 'WASD / arrows',
      moveHintB: 'Tap tiles or swipe',
      objCollect: (collected: number, goal: number) =>
        `GOAL: Claim ${collected}/${goal} Relic Chests to unseal the Exit`,
      objUnlocked: 'EXIT UNSEALED! Escape through the green exit gate!',
      objLegacy: 'Find the green exit gate and escape!',
      objSafePill: (left: number) => `${left} safe`,
      objHuntPill: 'HUNT ACTIVE',
      openingTitle: '3-SECOND BRIEFING',
      openingGoalLine: (goal: number, spawnSteps: number) =>
        `1. Claim ${goal} chests to unlock the Exit (${spawnSteps} safe steps head start)`,
      openingSkillLine: (skillName: string) =>
        `2. [Space] ${skillName}: 1 use/run — kept if conditions aren't met`,
      openingItemLine:
        '3. [Q] Flare (4.5s light + 1st mud ahead) · [E] Shock (1s stun ≤4 visible) · Full slots leave ground drops',
      openingDismiss: 'Press WASD / Arrows or tap the maze to start!',
      needVisibleHunterFlash: 'Need visible hunter within 4 walk steps (Shock Bomb kept)',
      needChargingHunterBash: 'Need hunter within 3 walk steps (Shield Bash kept)',
      needAdjacentCrackedWall: 'Need an adjacent cracked wall with clear landing (Drill kept)',
      coachUnlockedApex:
        'Exit open! Extract now or push a side corridor for an extra relic.',
      coachUnlockedLegacy: 'Reach the green exit gate',
      coachStart: (spawnSteps: number, relicsNeeded: number) =>
        `Read signs (lantern/mud) · Need ${relicsNeeded} relics to unlock · ${spawnSteps} safe steps`,
      coachEarly: (remaining: number) =>
        `${remaining} safe ${remaining === 1 ? 'step' : 'steps'} left · Save or spend Flare [Q] wisely`,
      coachHunt: (relicsNeeded: number) =>
        `Claim ${relicsNeeded} more ${relicsNeeded === 1 ? 'relic' : 'relics'} · Watch hatched threat zones`,
      guideHeading: 'FIELD GUIDE',
      pauseHeading: 'PAUSED',
      motionLow: 'Motion: Reduced (hatched zones kept)',
      motionStd: 'Motion: Standard',
      guideGoal: (spawnSteps: number, goal: number, total: number) =>
        `Read signs during ${spawnSteps} safe steps, claim ${goal > 0 ? `${goal} relics` : 'relics'} to unlock the Exit (${total} total), and escape toward `,
      guideHunterTitle: (name: string, skill: string) =>
        `Today's Hunter · ${name} (${skill}):`,
      guideControlsTitle: 'Tactical Controls',
      guideMove: 'Move:',
      guideMoveKeys: 'WASD / Arrows / Tap / Swipe',
      guideSpace: '1 skill/run (Bash hunter ≤3 steps + guard / Drill cracked wall; kept if miss)',
      guideTools: 'Flare (4.5s 6-tile light + 1st mud <=2 ahead) · Shock (1s stun ≤4 visible)',
      guidePause: 'Pause & Guide',
      guideItemsTitle: 'Signs, Walls & Traps',
      guideGoldChest: 'Relics: 2nd unseals exit; each relic permanently speeds up hunter pursuit',
      guideBoonChest: 'Branch Signs: Lantern marks supply branch; mud drop marks risky mud shortcut',
      guideCursedChest: 'Cracked Wall: Delver can drill straight through; open to both sides afterward',
      guideMud: 'Mud (2-Way): Slows runner OR stuns hunter 1.2s when stepped on; full slots leave drops!',
      backBtn: 'Back [Esc]',
      resumeBtn: 'Resume [P / Esc]',
      enterDarkBtn: 'Enter maze',
      restartBtn: 'Restart [R]',
      switchRunnerBtn: 'Switch Hero',
      canvasAria: (runnerName: string, hunterName: string | null) =>
        `Maze. Hero: ${runnerName}.${hunterName ? ` Hunter: ${hunterName}.` : ''} Use WASD, arrow keys, tap, or swipe to move.`,
      connectLoadErr: 'Could not load the daily challenge. Try again.',
      connectLostErr: 'Connection lost. Retry to link this run.',
      serviceUnavailable: 'The game service is unavailable.',
      requireFinished: 'A finished signed-in run is required.',
      escapeRate: (attempts: number, escapes: number) =>
        attempts
          ? `First-run escape rate: ${Math.round((100 * escapes) / attempts)}% (${escapes}/${attempts})`
          : 'No finished runs yet',
      minimapDefault: 'Maze map',
    };

export const CANVAS_TEXT = IS_ZH
  ? {
      flareUse: '烈焰灼亮!',
      flashFrozen: '磁暴冻结!',
      flarePack: '烈焰弹 +1 [Q]',
      flashPack: '磁暴弹 +1 [E]',
      needMoreRelics: (need: number) => `还差 ${need} 个宝箱解锁出口!`,
      staggered: '战吼震慑!',
      hunterAwokeFloat: '猎手已苏醒!',
      exitUnlockedFloat: (gained: number) => `逃生门已开! +${gained}`,
      allRelicsFloat: (gained: number) => `全宝箱集齐! +${gained}`,
      relicFloat: (gained: number) => `遗物 +${gained}`,
      boonFloat: (badge: string) => `祝福进化: ${badge}!`,
      cursedFloat: (gained: number) => `血咒翻倍 +${gained * 2} · 获磁暴弹!`,
      mudTrapFloat: '陷入毒泥!',
      bashFloat: '盾击震退!',
      boggedFloat: '猎手陷泥定身!',
      scorchFloat: '烈焰灼伤!',
      shockFloat: '磁暴炸裂!',
      purgeFloat: '清除毒泥!',
      zoneWolf: '扑击危险',
      zoneLion: '狮吼范围',
      zoneTiger: '暗袭范围',
      calloutWolf: '⚡ 恐狼扑击! 撤出斜纹格或 [空格] 盾击打断',
      calloutLion: '⚡ 雄狮战吼! 撤出斜纹格或 [空格]/[E] 打断',
      calloutTiger: '⚡ 幽虎暗袭! 避开斜纹格或 [空格]/[E] 打断',
      calloutAwoke: '猎手已出动! 首发攻击留有 800ms 反应窗口',
      calloutUnlocked: '出口已开启! 猎手进入狂暴——速往绿色大门逃生!',
      feverMax: (combo: number, mult: string) => `狂热 ×${combo} · ${mult}倍 MAX!`,
      fever: (combo: number, mult: string) => `狂热 ×${combo} · ${mult}倍`,
      combo: (combo: number, mult: string) => `连击 ×${combo} · ${mult}倍`,
    }
  : {
      flareUse: 'SOLAR FLARE!',
      flashFrozen: 'SHOCK STUN!',
      flarePack: 'FLARE [Q]',
      flashPack: 'SHOCK [E]',
      needMoreRelics: (need: number) =>
        `NEED ${need} MORE ${need === 1 ? 'CHEST' : 'CHESTS'}!`,
      staggered: 'STAGGERED!',
      hunterAwokeFloat: 'HUNTER AWOKE!',
      exitUnlockedFloat: (gained: number) => `EXIT UNSEALED! +${gained}`,
      allRelicsFloat: (gained: number) => `ALL CHESTS! +${gained}`,
      relicFloat: (gained: number) => `+${gained} RELIC!`,
      boonFloat: (badge: string) => `BOON: ${badge.toUpperCase()}!`,
      cursedFloat: (gained: number) => `CURSED ×2 (+${gained * 2}) · SHOCK!`,
      mudTrapFloat: 'MUD TRAP!',
      bashFloat: 'SHIELD BASH!',
      boggedFloat: 'HUNTER BOGGED!',
      scorchFloat: 'SCORCHED!',
      shockFloat: 'SHOCK BOMB!',
      purgeFloat: 'MUD PURGED!',
      zoneWolf: 'POUNCE ZONE',
      zoneLion: 'ROAR ZONE',
      zoneTiger: 'AMBUSH ZONE',
      calloutWolf: '⚡ POUNCE! Step out or [Space] Bash!',
      calloutLion: '⚡ ROAR! Step out or [Space]/[E] Interrupt!',
      calloutTiger: '⚡ AMBUSH! Evade hatched zone or Interrupt!',
      calloutAwoke: 'HUNTER LIVE! 800ms window on first attack',
      calloutUnlocked: 'EXIT OPEN! FRENZY ACTIVE — SPRINT TO GREEN GATE!',
      feverMax: (combo: number, mult: string) => `FEVER ×${combo} · ×${mult} MAX!`,
      fever: (combo: number, mult: string) => `FEVER ×${combo} · ×${mult}`,
      combo: (combo: number, mult: string) => `COMBO ×${combo} · ×${mult}`,
    };

export const RESULT_TEXT = IS_ZH
  ? {
      overlayAria: '战绩结算',
      runNumber: (dateKey: string, runs: number) =>
        `${dateKey} · 第 ${runs} 局`,
      outcomeTitle: (outcome: Outcome) =>
        outcome === 'escaped' ? '成功逃脱' : '挑战失败',
      rankAria: (grade: DailyGrade) => `评价等级 ${grade}`,
      hookSealed: (need: number) => `出口尚未解封——还差 ${need} 个遗物宝箱开启。`,
      hookHeartbreaker: (steps: number) =>
        `功亏一篑！距离开启的逃生门仅差 ${steps} 步之遥！`,
      hookCaught: (steps: number, relics: number, total: number) =>
        `距离开启的出口还有 ${steps} 步（宝箱 ${relics}/${total}）。`,
      hookDark: '猎手追上了你的步伐，再战一局反制它！',
      hookSPlus: (maxCombo: number) =>
        `传说级 S+ 通关！${maxCombo >= 3 ? `最高 ×${maxCombo} 连击 · ` : ''}复制战绩炫耀一下！`,
      hookGap: (pts: string, next: DailyGrade, remainingRelics: number) =>
        `距离 ${next} 级只差 ${pts} 分——${remainingRelics > 0 ? '多拿一个宝箱或壁咚/击退猎手打连击！' : '利用盾击壁咚、破墙与陷泥拉高连击倍率！'}`,
      hookFullClear: (total: number) => `完美全收集！全部 ${total} 个遗物宝箱无一遗漏！`,
      hookMoreRelics: (remaining: number) =>
        `迷宫中还有 ${remaining} 个宝箱——敢不敢再冲一局全收？`,
      copiedToast: '已复制战绩，可直接粘贴分享！',
      copiedBanner: '已复制到剪贴板！',
      scoreLabel: '总分',
      timeLabel: '耗时',
      stepsLabel: '步数',
      relicsLabel: '宝箱',
      maxComboLabel: '最高连击',
      streakLabel: '连胜天数',
      starsAria: '每日三星精通',
      starEscape: '逃脱成功',
      starAllRelics: '5/5 全收集',
      starOutplay: '大师反制',
      retrySave: '重新保存',
      revealHeading: '迷宫路线复盘',
      minimapAria: '本局迷宫全貌与你的行进轨迹',
      legendTrail: '足迹',
      legendRelic: '宝箱',
      legendExit: '出口',
      legendHunter: '猎手',
      boardHeading: '今日高分榜 Top 5',
      boardAria: '今日排行榜',
      boardEmpty: '今日尚无逃脱通关记录。',
      playAgain: '再来一局',
      switchRunner: '更换英雄',
      copyBtn: '复制战绩',
      manualCopyHint: '请手动选中并复制下方战绩文本：',
      manualCopyAria: '完整战绩文本',
      statusNewBest: (rank: number) => `刷新个人最佳 · 当前第 #${rank} 名`,
      statusSavedRank: (rank: number) => `已保存战绩 · 最佳排名 #${rank}`,
      statusFirstSaved: '今日首局成绩已保存',
      statusReplaySaved: '重玩记录已保存',
      statusPractice: '练习模式 · 仅本地保存',
      statusFailed: '本地记录 · 保存失败',
      statusSaving: '正在保存战绩…',
      bestAtRelics: (relics: number, steps: number, timeSec: string) =>
        `同带 ${relics} 件遗物最佳：${steps} 步 / ${timeSec}`,
      redesignDebrief: (flags: {
        burnedMud: boolean;
        drilledWall: boolean;
        hunterBogged: boolean;
        usedBash: boolean;
        usedFlash: boolean;
        escaped: boolean;
      }) =>
        flags.burnedMud
          ? '你烧掉了一块泥。下一回可以绕石廊，把烈焰弹留到后面。'
          : flags.drilledWall
            ? '这条破口也能被猎手走过去。下次可以把它留到被追时。'
            : flags.hunterBogged
              ? '未触发的毒泥绊住了猎手 1.2 秒，替你抢回关键节奏。'
              : flags.usedBash
                ? '盾击在近距离打断了蓄力。下一次也可试着提前退步留住技能。'
                : flags.usedFlash
                  ? '磁暴弹帮你硬控脱身。想走得更快，可试着从侧翼补给廊绕出。'
                  : flags.escaped
                    ? '未依赖爆破或清泥道具即成功撤离！可挑战多拿一件遗物冲榜。'
                    : '开局提灯对应补给路、泥滴对应泥潭近道；首发斜纹攻击有 800ms 撤出或打断。',
      formatShare: (params: {
        dateKey: string;
        outcome: Outcome;
        timeMs: number;
        relics: number;
        streak: number;
        mode: RunMode;
        score: number;
        timeline: readonly TimelineEvent[];
        grade?: DailyGrade | null;
        styleScore?: number;
        stars?: number;
      }) => {
        const modeLabel = {
          first: '每日首局',
          replay: '重玩',
          practice: '练习',
        }[params.mode];
        const { RELIC_COUNT } = rulesForDate(params.dateKey);
        const rankTag = params.grade ? ` [${params.grade} 级]` : '';
        const styleTag =
          params.styleScore && params.styleScore > 0
            ? ` | ⚡ +${params.styleScore}`
            : '';
        const starTag =
          params.stars && params.stars > 0
            ? ` · ${'⭐'.repeat(params.stars)}`
            : '';
        const symbols: Readonly<Record<TimelineEvent, string>> = {
          step: '⬛',
          relic: '🟨',
          flare: '🟦',
          stun: '⚡',
          mud: '🟪',
          escaped: '🟩',
          caught: '💀',
        };
        const bar = params.timeline
          .map((e, i) =>
            e === 'step' && params.timeline[i - 1] === 'step' ? '' : symbols[e]
          )
          .join('');
        const sec = `${(params.timeMs / 1000).toFixed(1)}s`;
        const outcomeStr =
          params.outcome === 'escaped' ? '成功逃脱' : '挑战失败';
        return [
          `🌑 暗黑迷宫逃生 — ${params.dateKey}${rankTag}`,
          `${params.outcome === 'escaped' ? '🏃' : '💀'} ${outcomeStr} 耗时 ${sec} | 💎 ${params.relics}/${RELIC_COUNT}${styleTag} | 🔥 连胜：${params.streak}`,
          bar,
          `总分：${new Intl.NumberFormat('zh-CN').format(params.score)} (${modeLabel})${starTag}`,
        ].join('\n');
      },
    }
  : {
      overlayAria: 'Run result',
      runNumber: (dateKey: string, runs: number) =>
        `${dateKey} UTC · Run #${runs}`,
      outcomeTitle: (outcome: Outcome) => outcomeLabel(outcome),
      rankAria: (grade: DailyGrade) => `Rank ${grade}`,
      hookSealed: (need: number) =>
        `Exit was still sealed — needed ${need} more ${need === 1 ? 'relic' : 'relics'}.`,
      hookHeartbreaker: (steps: number) =>
        `HEARTBREAKER! Caught just ${steps} ${steps === 1 ? 'step' : 'steps'} from the open exit!`,
      hookCaught: (steps: number, relics: number, total: number) =>
        `Caught ${steps} steps from the open exit (${relics}/${total} relics).`,
      hookDark: 'The dark claimed you.',
      hookSPlus: (maxCombo: number) =>
        `LEGENDARY S+ CLEAR! ${maxCombo >= 3 ? `Peak ×${maxCombo} combo · ` : ''}Paste this flex in the comments!`,
      hookGap: (pts: string, next: DailyGrade, remainingRelics: number) =>
        `${pts} pts shy of ${next} Rank — ${remainingRelics > 0 ? 'greed another chest or chain a bash/drill!' : 'chain wall slams & bog stuns for higher combo!'}`,
      hookFullClear: (total: number) => `Full clear! All ${total} relics claimed!`,
      hookMoreRelics: (remaining: number) =>
        `${remaining} more ${remaining === 1 ? 'relic' : 'relics'} left in the dark — dare another run?`,
      copiedToast: 'COPIED! PASTE IN COMMENTS',
      copiedBanner: 'COPIED! PASTE IN COMMENTS',
      scoreLabel: 'Score',
      timeLabel: 'Time',
      stepsLabel: 'Steps',
      relicsLabel: 'Relics',
      maxComboLabel: 'Max Combo',
      streakLabel: 'Streak',
      starsAria: 'Daily mastery stars',
      starEscape: 'Escape',
      starAllRelics: '5/5 Relics',
      starOutplay: 'Outplay',
      retrySave: 'Retry save',
      revealHeading: 'Maze Reveal',
      minimapAria: 'Revealed daily maze and your trail',
      legendTrail: 'Trail',
      legendRelic: 'Relic',
      legendExit: 'Exit',
      legendHunter: 'Hunter',
      boardHeading: "Today's Top 5",
      boardAria: "Today's leaderboard",
      boardEmpty: 'No escapes on the board yet.',
      playAgain: 'Play again',
      switchRunner: 'Switch Hero',
      copyBtn: 'Copy result',
      manualCopyHint: 'Select and copy your result.',
      manualCopyAria: 'Full result text',
      statusNewBest: (rank: number) => `New personal best · Rank #${rank}`,
      statusSavedRank: (rank: number) => `Saved · Personal best rank #${rank}`,
      statusFirstSaved: 'First run saved',
      statusReplaySaved: 'Replay saved',
      statusPractice: 'Practice · Local result',
      statusFailed: 'Local result · Save failed',
      statusSaving: 'Saving result…',
      bestAtRelics: (relics: number, steps: number, timeSec: string) =>
        `Best with ${relics} relics: ${steps} steps · ${timeSec}`,
      redesignDebrief: (flags: {
        burnedMud: boolean;
        drilledWall: boolean;
        hunterBogged: boolean;
        usedBash: boolean;
        usedFlash: boolean;
        escaped: boolean;
      }) =>
        flags.burnedMud
          ? 'You burned a mud trap. Next run you can detour the corridor and save Flare for later.'
          : flags.drilledWall
            ? 'The hunter can also use that drilled breach — try saving it for a tight chase.'
            : flags.hunterBogged
              ? 'Leaving intact mud bogged the hunter for 1.2s — a key tempo swing!'
              : flags.usedBash
                ? 'Shield Bash interrupted the windup cleanly; next run try baiting early without spending Bash.'
                : flags.usedFlash
                  ? 'Shock Bomb bought 1s of breathing room — test taking the supply flank next attempt.'
                  : flags.escaped
                    ? 'Clean escape with zero wall drills or mud burns — try extracting an extra relic next run!'
                    : 'Lantern signs lead to supplies, mud signs warn of shortcuts; first player threat gives 800ms to react.',
      formatShare: shareResult,
    };

export const LOCAL_API_TEXT = IS_ZH
  ? {
      defaultUser: '探索者',
      invalidDateOrRun: '无效的日期或对局编号。',
      selectRunnerFirst: '请先选择一位英雄再开始挑战。',
      dailyChanged: '今日迷宫已跨日切换，请重新载入。',
      invalidDate: '无效的日期格式。',
      runNotFound: '未找到对应的对局记录。',
      invalidTrail: '无效的足迹轨迹。',
      invalidAction: '操作记录包含非法移动或技能。',
      invalidResult: '无效的结算参数。',
      windowClosed: '该挑战日的结算保存窗口已过期。',
      resultConflict: '本局已经保存过不同的结算结果。',
      invalidLog: '操作回放日志无效。',
      mismatchResult: '结算数据与过程回放验证不一致。',
      notFound: '未找到目标接口。',
    }
  : {
      defaultUser: 'Explorer',
      invalidDateOrRun: 'Invalid date or run ID.',
      selectRunnerFirst: 'Select a hero before starting.',
      dailyChanged: 'The daily maze has changed.',
      invalidDate: 'Invalid date.',
      runNotFound: 'Run not found.',
      invalidTrail: 'Invalid trail.',
      invalidAction: 'Invalid move or ability.',
      invalidResult: 'Invalid run result.',
      windowClosed: 'The window for saving this run has closed.',
      resultConflict: 'A different result was already saved.',
      invalidLog: 'Invalid action log.',
      mismatchResult: 'The result does not match the replayed run.',
      notFound: 'Endpoint not found.',
    };
