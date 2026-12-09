import { DELTAS, DIRECTIONS, type Rules } from './constants.ts';
import type { Run } from './engine.ts';
import { hunterCanSee } from './hunter.ts';
import {
  dailyBoon,
  dailyHunter,
  RUNNER_KITS,
  TUNED_RUNNER_MOVE_MS,
  TUNED_RUNNER_MUD_MS,
  type Ability,
  type Cast,
  type Hunter,
  type Runner,
} from './loadout.ts';
import {
  computeShadowcast,
  coordKey,
  isPath,
  manhattan,
  routeTo,
  sameCoord,
  searchPaths,
} from './maze.ts';
import { relicValue } from './share.ts';
import type { Coord, DailyBoon, Direction, RelicTier } from './types.ts';

export const MAX_LOADOUT_TIME_MS = 30 * 60_000;
export const MAX_RUN_ACTIONS = 30_000;
export const MAX_CHARGES = 2;
export const OVERHAUL_MAX_CHARGES = 3;
export const SKILL_RECHARGE_MS = 8000;
export const COMBO_WINDOW_MS = 5000;
export const ADRENALINE_MS = 1200;

export function maxSkillCharges(run: Run): number {
  if (run.rules.TACTICAL_REDESIGN) return 1;
  return run.rules.ACTION_OVERHAUL ? OVERHAUL_MAX_CHARGES : MAX_CHARGES;
}

export type Cue =
  | 'loot'
  | 'boon'
  | 'cursed'
  | 'breach'
  | 'crash'
  | 'expose'
  | 'ward'
  | 'unlocked'
  | 'sealed'
  | 'flarePack'
  | 'flashPack'
  | Ability
  | 'block'
  | 'interrupt'
  | 'dodge'
  | 'resist'
  | 'closeCall'
  | 'roarHit'
  | 'attack'
  | 'bash'
  | 'bogged'
  | 'scorch'
  | 'shock'
  | 'purge';
type Attack = { kind: Cast['hunter']; cells: Coord[] };
export type StyleBonus = Readonly<{
  label: string;
  points: number;
  combo: number;
  at: number;
}>;
export type TraverseFn = (cell: Coord, skipMud: boolean) => void;
export type Loadout = {
  cast: Cast;
  charges: number;
  flare: boolean;
  flash: boolean;
  skillReadyAt: number;
  rechargeAt: number;
  lastDir: Direction;
  guardUntil: number;
  sureFootUntil: number;
  turn: number;
  specialReady: number;
  attack: Attack | null;
  firstThreatTelegraphUsed: boolean;
  attackResolveAt: number | null;
  burnedMud: boolean;
  drilledWall: boolean;
  usedBash: boolean;
  usedFlash: boolean;
  hunterBogged: boolean;
  cue: { kind: Cue; at: number } | null;
  styleScore: number;
  closeCallUntil: number;
  combo: number;
  comboUntil: number;
  maxCombo: number;
  adrenalineUntil: number;
  boon: DailyBoon | null;
  frostWard: boolean;
  beaconUntil: number;
  canBreach: boolean;
  breachedWalls: Set<string>;
  lastBonus: StyleBonus | null;
};

export function createLoadout(
  dateKey: string,
  runner: Runner,
  rules?: Rules
): Loadout {
  return {
    cast: { runner, hunter: dailyHunter(dateKey) },
    charges: rules?.TACTICAL_REDESIGN ? 1 : rules?.ACTION_OVERHAUL ? 2 : 1,
    flare: Boolean(rules?.CHASE_REBALANCE),
    flash: false,
    skillReadyAt: 0,
    rechargeAt: 0,
    lastDir: 'east',
    guardUntil: 0,
    sureFootUntil: 0,
    turn: 0,
    specialReady: 2,
    attack: null,
    firstThreatTelegraphUsed: false,
    attackResolveAt: null,
    burnedMud: false,
    drilledWall: false,
    usedBash: false,
    usedFlash: false,
    hunterBogged: false,
    cue: null,
    styleScore: 0,
    closeCallUntil: 0,
    combo: 0,
    comboUntil: 0,
    maxCombo: 0,
    adrenalineUntil: 0,
    boon: null,
    frostWard: false,
    beaconUntil: 0,
    canBreach: false,
    breachedWalls: new Set(),
    lastBonus: null,
  };
}

export function syncSkillRecharge(run: Run, now: number) {
  const kit = run.kit;
  if (!kit || !run.rules.ACTION_OVERHAUL || run.rules.TACTICAL_REDESIGN) return;
  const cap = maxSkillCharges(run);
  if (kit.charges >= cap) {
    kit.rechargeAt = 0;
    return;
  }
  if (kit.rechargeAt === 0) {
    kit.rechargeAt = now + SKILL_RECHARGE_MS;
    return;
  }
  while (kit.charges < cap && kit.rechargeAt > 0 && now >= kit.rechargeAt) {
    kit.charges++;
    kit.rechargeAt =
      kit.charges < cap ? kit.rechargeAt + SKILL_RECHARGE_MS : 0;
  }
}

export function isWalkable(run: Run, cell: Coord): boolean {
  return (
    isPath(run.maze, cell) || Boolean(run.kit?.breachedWalls.has(coordKey(cell)))
  );
}

export function breachLanding(
  run: Run,
  from: Coord,
  direction: Direction
): { wall: Coord; landing: Coord } | null {
  const kit = run.kit;
  if (
    !run.rules.APEX_EDITION ||
    !kit ||
    kit.cast.runner !== 'delver' ||
    !kit.canBreach ||
    kit.sureFootUntil <= run.timeMs
  )
    return null;
  const delta = DELTAS[direction];
  const wall = { x: from.x + delta.x, y: from.y + delta.y };
  const landing = { x: from.x + 2 * delta.x, y: from.y + 2 * delta.y };
  const size = run.maze.size;
  if (
    wall.x <= 0 ||
    wall.x >= size - 1 ||
    wall.y <= 0 ||
    wall.y >= size - 1 ||
    run.maze.grid[wall.y]?.[wall.x]?.kind !== 'wall' ||
    kit.breachedWalls.has(coordKey(wall)) ||
    !isWalkable(run, landing)
  )
    return null;
  return { wall, landing };
}

export function drillTarget(
  run: Run,
  from: Coord,
  direction: Direction
): { wall: Coord; landing: Coord } | null {
  const delta = DELTAS[direction];
  const wall = { x: from.x + delta.x, y: from.y + delta.y };
  const landing = { x: from.x + 2 * delta.x, y: from.y + 2 * delta.y };
  const size = run.maze.size;
  if (
    wall.x <= 0 ||
    wall.x >= size - 1 ||
    wall.y <= 0 ||
    wall.y >= size - 1 ||
    run.maze.grid[wall.y]?.[wall.x]?.kind !== 'wall' ||
    run.kit?.breachedWalls.has(coordKey(wall)) ||
    !isWalkable(run, landing)
  )
    return null;
  return { wall, landing };
}

export function isHunterVisible(run: Run): boolean {
  if (!run.monster) return false;
  const baseRadius = torchRadius(run);
  const radius =
    run.timeMs < run.flareUntil
      ? Math.max(baseRadius, flareRadius(run))
      : baseRadius;
  const monsterCell = run.maze.grid[run.monster.y]?.[run.monster.x];
  if (!monsterCell) return false;
  return computeShadowcast(
    run.maze,
    run.player,
    radius,
    run.kit?.breachedWalls
  ).has(monsterCell);
}

export function hunterWalkDistance(run: Run): number {
  if (!run.monster) return Infinity;
  return (
    searchPaths(
      run.player,
      (cell) => isWalkable(run, cell),
      run.monster
    ).distances.get(coordKey(run.monster)) ?? Infinity
  );
}

export function adjacentCrackedWall(
  run: Run
): { wall: Coord; landing: Coord; dir: Direction } | null {
  const kit = run.kit;
  const walls = run.maze.crackedWalls;
  if (!kit || !walls?.length) return null;
  const order: readonly Direction[] = [
    kit.lastDir,
    ...DIRECTIONS.filter((d) => d !== kit.lastDir),
  ];
  for (const dir of order) {
    const d = DELTAS[dir];
    const wall = { x: run.player.x + d.x, y: run.player.y + d.y };
    const wallKey = coordKey(wall);
    if (!walls.includes(wallKey) || kit.breachedWalls.has(wallKey)) continue;
    const landing = { x: run.player.x + 2 * d.x, y: run.player.y + 2 * d.y };
    if (!isWalkable(run, landing)) continue;
    if (run.monster && sameCoord(run.monster, landing)) continue;
    return { wall, landing, dir };
  }
  return null;
}

export function frontVisibleMud(run: Run): Coord | null {
  const kit = run.kit;
  if (!kit) return null;
  const d = DELTAS[kit.lastDir];
  for (let step = 1; step <= 2; step++) {
    const next = { x: run.player.x + d.x * step, y: run.player.y + d.y * step };
    if (!isWalkable(run, next)) break;
    const cell = run.maze.grid[next.y]?.[next.x];
    if (cell?.event === 'mud' && !run.consumed.has(coordKey(cell))) {
      return cell;
    }
  }
  return null;
}

export function purgeMudNear(
  run: Run,
  center: Coord,
  radius: number
): number {
  const size = run.maze.size;
  let purged = 0;
  const minY = Math.max(0, center.y - radius);
  const maxY = Math.min(size - 1, center.y + radius);
  const minX = Math.max(0, center.x - radius);
  const maxX = Math.min(size - 1, center.x + radius);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (manhattan(center, { x, y }) > radius) continue;
      const cell = run.maze.grid[y]?.[x];
      if (!cell || cell.event !== 'mud') continue;
      const key = coordKey(cell);
      if (run.consumed.has(key)) continue;
      run.consumed.add(key);
      purged++;
    }
  }
  return purged;
}

export function knockbackHunter(
  run: Run,
  steps: number
): { pushed: number; slammedWall: boolean; bogged: boolean } {
  if (!run.monster) return { pushed: 0, slammedWall: false, bogged: false };
  const { distances } = searchPaths(run.player, (cell) =>
    isWalkable(run, cell)
  );
  let pushed = 0;
  let slammedWall = false;
  let bogged = false;
  let current: Coord = run.monster;
  for (let i = 0; i < steps; i++) {
    const curDist = distances.get(coordKey(current)) ?? 0;
    let bestNext: Coord | null = null;
    let bestScore = -Infinity;
    for (const dir of DIRECTIONS) {
      const d = DELTAS[dir];
      const next = { x: current.x + d.x, y: current.y + d.y };
      if (!isWalkable(run, next) || sameCoord(next, run.player)) continue;
      const nextDist = distances.get(coordKey(next));
      if (nextDist === undefined || nextDist <= curDist) continue;
      const score = nextDist * 100 + manhattan(run.player, next);
      if (score > bestScore) {
        bestScore = score;
        bestNext = next;
      }
    }
    if (!bestNext) {
      slammedWall = true;
      break;
    }
    current = bestNext;
    run.monster = current;
    pushed++;
    const key = coordKey(current);
    const cell = run.maze.grid[current.y]?.[current.x];
    if (cell?.event === 'mud' && !run.consumed.has(key)) {
      run.consumed.add(key);
      run.stunUntil = Math.max(run.stunUntil, run.timeMs + 1200);
      if (run.kit?.attack) {
        run.kit.attack = null;
        run.kit.attackResolveAt = null;
        run.kit.specialReady = Math.max(
          run.kit.specialReady,
          run.kit.turn + 4
        );
      }
      if (run.kit) run.kit.hunterBogged = true;
      bogged = true;
      break;
    }
  }
  return { pushed, slammedWall, bogged };
}

export function activeCombo(run: Run): number {
  const kit = run.kit;
  if (!kit || run.timeMs > kit.comboUntil) return 0;
  return kit.combo;
}

export function bumpCombo(run: Run, grantAdrenaline = true): number {
  const kit = run.kit;
  if (!kit || !run.rules.CHASE_REBALANCE) return 1;
  kit.combo = activeCombo(run) + 1;
  kit.comboUntil = run.timeMs + COMBO_WINDOW_MS;
  if (kit.combo > kit.maxCombo) kit.maxCombo = kit.combo;
  if (grantAdrenaline) {
    kit.adrenalineUntil = Math.max(
      kit.adrenalineUntil,
      run.timeMs + ADRENALINE_MS
    );
  }
  return kit.combo;
}

export function awardStyle(
  run: Run,
  label: string,
  basePoints: number,
  cue: Cue,
  options: {
    preserveSameTickCue?: boolean;
    refundCharge?: boolean;
    resetCooldown?: boolean;
    adrenaline?: boolean;
  } = {}
) {
  const kit = run.kit;
  if (!kit || !run.rules.CHASE_REBALANCE) return;
  const combo = bumpCombo(run, options.adrenaline ?? true);
  const multiplier = 1 + Math.min(4, combo - 1) * 0.25;
  const points = Math.round(basePoints * multiplier);
  kit.styleScore += points;
  kit.lastBonus = { label, points, combo, at: run.timeMs };
  if (options.refundCharge) {
    kit.charges = Math.min(maxSkillCharges(run), kit.charges + 1);
    kit.skillReadyAt = run.timeMs;
    syncSkillRecharge(run, run.timeMs);
  } else if (options.resetCooldown) {
    kit.skillReadyAt = run.timeMs;
  }
  if (!options.preserveSameTickCue || kit.cue?.at !== run.timeMs)
    kit.cue = { kind: cue, at: run.timeMs };
}

export type RunnerStrategy = Readonly<{
  canUseSkill: (run: Run) => boolean;
  activate: (
    run: Run,
    now: number,
    tuned: boolean,
    onTraverse?: TraverseFn
  ) => boolean;
  moveMs: (tuned: boolean) => number;
  mudMs: (tuned: boolean) => number;
  torchBonus: (tuned: boolean) => number;
  flareBonus: number;
}>;

function runnerTimings(runner: Runner) {
  return {
    moveMs: (tuned: boolean) =>
      tuned ? TUNED_RUNNER_MOVE_MS[runner] : RUNNER_KITS[runner].moveMs,
    mudMs: (tuned: boolean) =>
      tuned ? TUNED_RUNNER_MUD_MS[runner] : RUNNER_KITS[runner].mudMs,
    flareBonus: RUNNER_KITS[runner].flareBonus,
  };
}

export const RUNNER_STRATEGIES: Readonly<Record<Runner, RunnerStrategy>> = {
  knight: {
    ...runnerTimings('knight'),
    canUseSkill: (run) => {
      if (!run.rules.TACTICAL_REDESIGN) return true;
      return Boolean(run.monster && hunterWalkDistance(run) <= 3);
    },
    activate: (run, now, tuned) => {
      const kit = run.kit;
      if (!kit) return false;
      if (run.rules.TACTICAL_REDESIGN) {
        if (!run.monster || hunterWalkDistance(run) > 3) return false;
        clearHunterAttack(run, 1200, false);
        knockbackHunter(run, 2);
        kit.guardUntil = Math.max(kit.guardUntil, now + 1200);
        kit.usedBash = true;
        awardStyle(run, 'SHIELD BASH', 180, 'bash');
        kit.cue = { kind: 'bash', at: now };
        return true;
      }
      kit.guardUntil = now + (tuned ? 1500 : 1400);
      if (!run.rules.ACTION_OVERHAUL) return false;
      const purged = purgeMudNear(run, run.player, 1);
      if (purged > 0) {
        awardStyle(run, 'MUD PURGED', 60 * purged, 'purge', {
          preserveSameTickCue: true,
        });
      }
      if (run.monster && manhattan(run.player, run.monster) <= 3) {
        const hadAttack = Boolean(kit.attack);
        clearHunterAttack(run, 1600, false);
        const kb = knockbackHunter(run, 3);
        if (hadAttack || kb.slammedWall) {
          awardStyle(run, 'SHIELD SLAM', 200, 'bash', { refundCharge: true });
        } else {
          awardStyle(run, 'SHIELD BASH', 120, 'bash');
        }
        if (kb.bogged) {
          awardStyle(run, 'BOGGED HUNTER', 150, 'bogged', {
            preserveSameTickCue: true,
          });
        }
        return true;
      }
      kit.cue = { kind: 'bash', at: now };
      return true;
    },
    torchBonus: () => 0,
  },
  delver: {
    ...runnerTimings('delver'),
    canUseSkill: (run) => {
      if (!run.rules.TACTICAL_REDESIGN) return true;
      return adjacentCrackedWall(run) !== null;
    },
    activate: (run, now, tuned, onTraverse) => {
      const kit = run.kit;
      if (!kit) return false;
      if (run.rules.TACTICAL_REDESIGN) {
        const hit = adjacentCrackedWall(run);
        if (!hit) return false;
        kit.breachedWalls.add(coordKey(hit.wall));
        kit.drilledWall = true;
        kit.lastDir = hit.dir;
        onTraverse?.(hit.landing, false);
        if (run.status === 'playing') {
          awardStyle(run, 'DRILL BREACH', 180, 'breach', {
            preserveSameTickCue: true,
          });
        }
        kit.cue = { kind: 'breach', at: now };
        return true;
      }
      kit.sureFootUntil = now + (tuned ? 3200 : 3000);
      if (run.rules.APEX_EDITION) kit.canBreach = true;
      run.lockUntil = now;
      if (!run.rules.ACTION_OVERHAUL) return false;
      const hit = drillTarget(run, run.player, kit.lastDir);
      if (hit) {
        kit.breachedWalls.add(coordKey(hit.wall));
        kit.canBreach = false;
        purgeMudNear(run, hit.landing, 1);
        onTraverse?.(hit.landing, true);
        if (run.status === 'playing') {
          awardStyle(run, 'DRILL BREACH', 180, 'breach', {
            preserveSameTickCue: true,
          });
        }
        return true;
      }
      const purged = purgeMudNear(run, run.player, 2);
      if (
        run.monster &&
        manhattan(run.player, run.monster) <= 2 &&
        run.status === 'playing'
      ) {
        clearHunterAttack(run, 1600, false);
        const kb = knockbackHunter(run, 1);
        awardStyle(run, 'SEISMIC HIT', 150, 'breach');
        if (kb.bogged) {
          awardStyle(run, 'BOGGED HUNTER', 150, 'bogged', {
            preserveSameTickCue: true,
          });
        }
        return true;
      }
      if (purged > 0) {
        awardStyle(run, 'MUD PURGED', 60 * purged, 'purge');
        return true;
      }
      return false;
    },
    torchBonus: () => 0,
  },
};

export type RelicStrategy = (run: Run, kit: Loadout, apex: boolean) => void;

export const RELIC_STRATEGIES: Readonly<Record<RelicTier, RelicStrategy>> = {
  gold: (run, kit) => {
    kit.charges = Math.min(maxSkillCharges(run), kit.charges + 1);
    syncSkillRecharge(run, run.timeMs);
    if (run.rules.ACTION_OVERHAUL) {
      kit.adrenalineUntil = Math.max(kit.adrenalineUntil, run.timeMs + 1600);
      run.flareUntil = Math.max(run.flareUntil, run.timeMs + 1500);
    }
  },
  boon: (run, kit, apex) => {
    kit.charges = Math.min(maxSkillCharges(run), kit.charges + 1);
    syncSkillRecharge(run, run.timeMs);
    if (!apex) return;
    const boon = dailyBoon(run.maze.dateKey);
    kit.boon = boon;
    if (boon === 'frostward') kit.frostWard = true;
  },
  cursed: (run, kit, apex) => {
    const cap = maxSkillCharges(run);
    if (!apex) {
      kit.charges = Math.min(cap, kit.charges + 1);
      syncSkillRecharge(run, run.timeMs);
      return;
    }
    kit.charges = cap;
    kit.rechargeAt = 0;
    kit.styleScore += relicValue(run.relics, run.rules);
    if (kit.flash) clearHunterAttack(run, run.rules.STUN_DURATION_MS, true);
    kit.flash = true;
    kit.beaconUntil = run.timeMs + 5000;
    run.enrageUntil = Math.max(run.enrageUntil, run.timeMs + 6000);
    if (run.rules.ACTION_OVERHAUL) {
      kit.adrenalineUntil = Math.max(kit.adrenalineUntil, run.timeMs + 3000);
    }
  },
};

export function moveDelay(run: Run) {
  const kit = run.kit;
  if (!kit) return run.rules.MOVE_COOLDOWN_MS;
  if (run.rules.TACTICAL_REDESIGN) return 135;
  if (run.rules.CHASE_REBALANCE) {
    const overhaul = Boolean(run.rules.ACTION_OVERHAUL);
    const minCap = overhaul ? 65 : 70;
    let base = RUNNER_STRATEGIES[kit.cast.runner].moveMs(true);
    if (kit.boon === 'windstep')
      base = Math.max(minCap, Math.round(base * (overhaul ? 0.85 : 0.88)));
    if (kit.adrenalineUntil > run.timeMs)
      return Math.max(minCap, Math.round(base * 0.8));
    return base;
  }
  return RUNNER_STRATEGIES[kit.cast.runner].moveMs(false);
}

export function torchRadius(run: Run) {
  const runnerBonus = run.kit
    ? RUNNER_STRATEGIES[run.kit.cast.runner].torchBonus(
        Boolean(run.rules.CHASE_REBALANCE)
      )
    : 0;
  const boonBonus = run.kit?.boon === 'torch' ? 1 : 0;
  return run.rules.TORCH_RADIUS_TILES + runnerBonus + boonBonus;
}

export function flareRadius(run: Run) {
  return (
    run.rules.FLARE_RADIUS_TILES +
    (run.kit ? RUNNER_STRATEGIES[run.kit.cast.runner].flareBonus : 0)
  );
}

export function clearHunterAttack(
  run: Run,
  duration: number,
  awardInterrupt = false
) {
  const stunDuration = run.kit
    ? HUNTER_ATTACK_STRATEGIES[run.kit.cast.hunter].stunFloor(
        duration,
        Boolean(run.rules.APEX_EDITION && !run.rules.TACTICAL_REDESIGN)
      )
    : duration;
  run.stunUntil = Math.max(run.stunUntil, run.timeMs + stunDuration);
  if (run.kit?.attack) {
    run.kit.attack = null;
    run.kit.attackResolveAt = null;
    run.kit.specialReady = Math.max(run.kit.specialReady, run.kit.turn + 4);
    if (awardInterrupt) {
      awardStyle(
        run,
        'INTERRUPTED',
        run.rules.ACTION_OVERHAUL ? 200 : 150,
        'interrupt',
        { refundCharge: !run.rules.TACTICAL_REDESIGN }
      );
    }
    return true;
  }
  return false;
}

export function consumeFrostWard(run: Run): boolean {
  const kit = run.kit;
  if (!kit || !kit.frostWard) return false;
  kit.frostWard = false;
  const overhaul = Boolean(run.rules.ACTION_OVERHAUL);
  clearHunterAttack(run, overhaul ? 2000 : 1400, false);
  if (overhaul) knockbackHunter(run, 2);
  awardStyle(run, 'FROST WARD', overhaul ? 180 : 150, 'ward', {
    resetCooldown: true,
  });
  return true;
}

export function pickup(run: Run, kind: 'relic' | 'flare' | 'stun') {
  const kit = run.kit;
  if (!kit) return;
  if (kind === 'relic') {
    const unlocked =
      run.rules.EXIT_RELIC_GOAL > 0 &&
      run.relics === run.rules.EXIT_RELIC_GOAL;
    if (run.rules.TACTICAL_REDESIGN) {
      if (run.rules.CHASE_REBALANCE) bumpCombo(run, false);
      kit.cue = { kind: unlocked ? 'unlocked' : 'loot', at: run.timeMs };
      return;
    }
    const tier = run.maze.relicTiers?.[coordKey(run.player)] ?? 'gold';
    const apex = Boolean(run.rules.APEX_EDITION);
    RELIC_STRATEGIES[tier](run, kit, apex);
    if (run.rules.CHASE_REBALANCE) bumpCombo(run, true);
    kit.cue = {
      kind: unlocked
        ? 'unlocked'
        : apex && (tier === 'boon' || tier === 'cursed')
          ? tier
          : 'loot',
      at: run.timeMs,
    };
  } else if (kind === 'flare') {
    if (kit.flare)
      run.flareUntil = Math.max(
        run.flareUntil,
        run.timeMs + run.rules.FLARE_DURATION_MS
      );
    kit.flare = true;
    kit.cue = { kind: 'flarePack', at: run.timeMs };
  } else {
    if (kit.flash) clearHunterAttack(run, run.rules.STUN_DURATION_MS, true);
    kit.flash = true;
    kit.cue = { kind: 'flashPack', at: run.timeMs };
  }
}

export function abilityReady(run: Run, ability: Ability) {
  const kit = run.kit;
  if (!kit || run.status !== 'playing') return false;
  if (ability === 'flash') {
    if (!kit.flash) return false;
    if (!run.rules.TACTICAL_REDESIGN) return true;
    return Boolean(
      run.monster !== null &&
        isHunterVisible(run) &&
        hunterWalkDistance(run) <= 4
    );
  }
  if (ability === 'flare') return kit.flare;
  if (!kit.charges || run.timeMs < kit.skillReadyAt) return false;
  return RUNNER_STRATEGIES[kit.cast.runner].canUseSkill(run);
}

export function applyAbility(
  run: Run,
  ability: Ability,
  onTraverse?: TraverseFn
) {
  const kit = run.kit;
  if (!kit || !abilityReady(run, ability)) return false;
  const now = run.timeMs;
  const overhaul = Boolean(run.rules.ACTION_OVERHAUL);
  const redesign = Boolean(run.rules.TACTICAL_REDESIGN);
  let interrupted = false;
  if (ability === 'flare') {
    kit.flare = false;
    run.flareUntil = Math.max(
      run.flareUntil,
      now + (overhaul ? 5000 : run.rules.FLARE_DURATION_MS)
    );
    if (redesign) {
      const mud = frontVisibleMud(run);
      if (mud) {
        run.consumed.add(coordKey(mud));
        kit.burnedMud = true;
        kit.cue = { kind: 'purge', at: now };
        interrupted = true;
      }
    } else if (overhaul) {
      const purged = purgeMudNear(run, run.player, 4);
      if (purged > 0) {
        awardStyle(run, 'MUD PURGED', 60 * purged, 'purge');
        interrupted = true;
      }
      if (run.monster && manhattan(run.player, run.monster) <= 4) {
        if (kit.attack?.kind === 'tiger') {
          clearHunterAttack(run, 1600, false);
          awardStyle(run, 'EXPOSED', 200, 'expose', { resetCooldown: true });
        } else {
          clearHunterAttack(run, 1400, false);
          awardStyle(run, 'SCORCHED', 120, 'scorch');
        }
        interrupted = true;
      }
    } else if (
      run.rules.APEX_EDITION &&
      kit.attack?.kind === 'tiger' &&
      run.monster &&
      manhattan(run.player, run.monster) <= flareRadius(run) + 1
    ) {
      clearHunterAttack(run, 1350, false);
      awardStyle(run, 'EXPOSED', 150, 'expose', { resetCooldown: true });
      interrupted = true;
    }
  } else if (ability === 'flash') {
    kit.flash = false;
    const stunMs = overhaul ? 3200 : run.rules.STUN_DURATION_MS;
    interrupted = clearHunterAttack(run, stunMs, !redesign);
    if (redesign) {
      kit.usedFlash = true;
      kit.cue = { kind: 'shock', at: now };
      interrupted = true;
    } else if (overhaul) {
      kit.adrenalineUntil = Math.max(kit.adrenalineUntil, now + 2200);
      let kb = { pushed: 0, slammedWall: false, bogged: false };
      if (run.monster && manhattan(run.player, run.monster) <= 4) {
        kb = knockbackHunter(run, 2);
      }
      if (!interrupted) {
        kit.cue = { kind: 'shock', at: now };
        interrupted = true;
      }
      if (kb.bogged) {
        awardStyle(run, 'BOGGED HUNTER', 150, 'bogged', {
          preserveSameTickCue: true,
        });
      }
    }
  } else {
    kit.charges--;
    const baseCd =
      overhaul && kit.boon === 'windstep' ? 650 : overhaul ? 800 : 1000;
    kit.skillReadyAt = now + baseCd;
    syncSkillRecharge(run, now);
    interrupted = RUNNER_STRATEGIES[kit.cast.runner].activate(
      run,
      now,
      Boolean(run.rules.CHASE_REBALANCE),
      onTraverse
    );
  }
  if (!interrupted) kit.cue = { kind: ability, at: now };
  return true;
}

export function blockHit(run: Run) {
  const kit = run.kit;
  if (!kit || kit.guardUntil <= run.timeMs) return false;
  kit.guardUntil = 0;
  const overhaul = Boolean(run.rules.ACTION_OVERHAUL);
  const redesign = Boolean(run.rules.TACTICAL_REDESIGN);
  const baseStun = overhaul
    ? 1500
    : redesign
      ? 1200
      : run.rules.CHASE_REBALANCE
        ? 1150
        : 750;
  clearHunterAttack(run, baseStun, false);
  if (overhaul || redesign) knockbackHunter(run, 2);
  if (run.rules.CHASE_REBALANCE) {
    awardStyle(run, 'PARRIED', overhaul ? 180 : 150, 'block', {
      refundCharge: !redesign,
    });
  } else {
    kit.cue = { kind: 'block', at: run.timeMs };
  }
  return true;
}

export function applyMud(run: Run) {
  const kit = run.kit;
  if (!kit) return run.rules.MUD_LOCK_MS;
  if (kit.sureFootUntil > run.timeMs) return 0;
  return RUNNER_STRATEGIES[kit.cast.runner].mudMs(
    Boolean(run.rules.CHASE_REBALANCE)
  );
}

export function checkCloseCall(run: Run, from: Coord) {
  const kit = run.kit;
  if (
    !kit ||
    !run.rules.CHASE_REBALANCE ||
    !run.monster ||
    run.status !== 'playing' ||
    run.timeMs < run.stunUntil ||
    run.timeMs < kit.closeCallUntil
  )
    return;
  if (
    manhattan(from, run.monster) === 1 &&
    manhattan(run.player, run.monster) === 2
  ) {
    kit.closeCallUntil = run.timeMs + 2500;
    awardStyle(run, 'CLOSE CALL', 80, 'closeCall', {
      preserveSameTickCue: true,
      adrenaline: false,
    });
  }
}

export function checkWolfCrash(
  run: Run,
  cells: readonly Coord[],
  movedAll: boolean
): boolean {
  const kit = run.kit;
  if (
    !run.rules.APEX_EDITION ||
    !kit ||
    kit.cast.hunter !== 'wolf' ||
    run.status !== 'playing' ||
    !run.monster ||
    kit.cue?.at === run.timeMs
  )
    return false;
  let crashed = !movedAll;
  if (!crashed && cells.length >= 2) {
    const end = cells[cells.length - 1]!;
    const prev = cells[cells.length - 2]!;
    const beyond = {
      x: end.x + (end.x - prev.x),
      y: end.y + (end.y - prev.y),
    };
    if (!isWalkable(run, beyond)) crashed = true;
  }
  if (crashed && manhattan(run.player, run.monster) <= 2) {
    run.stunUntil = Math.max(run.stunUntil, run.timeMs + 900);
    awardStyle(run, 'CRASHED', 150, 'crash', { resetCooldown: true });
    return true;
  }
  return false;
}

export function checkAttackDodge(run: Run, cells: readonly Coord[]) {
  const kit = run.kit;
  if (
    !kit ||
    !run.rules.CHASE_REBALANCE ||
    run.status !== 'playing' ||
    kit.cue?.at === run.timeMs
  )
    return;
  if (cells.some((cell) => manhattan(run.player, cell) <= 1)) {
    awardStyle(run, 'DODGED', 120, 'dodge', { resetCooldown: true });
  }
}

export type HunterAttackStrategy = Readonly<{
  attackCells: (
    run: Run,
    monster: Coord,
    paths: ReturnType<typeof searchPaths>,
    distance: number
  ) => Coord[];
  cooldown: (apex: boolean) => number;
  stunFloor: (duration: number, apex: boolean) => number;
  resolve: (run: Run, monster: Coord, cells: Coord[]) => Coord[];
}>;

export const HUNTER_ATTACK_STRATEGIES: Readonly<
  Record<Hunter, HunterAttackStrategy>
> = {
  wolf: {
    attackCells: (run, monster, _paths, distance) => {
      const x = run.player.x - monster.x;
      const y = run.player.y - monster.y;
      if (
        (x !== 0 && y !== 0) ||
        distance < 2 ||
        distance > 4 ||
        !hunterCanSee(
          run.maze,
          monster,
          run.player,
          4,
          false,
          run.kit?.breachedWalls
        )
      )
        return [];
      return [1, 2].map((step) => ({
        x: monster.x + Math.sign(x) * step,
        y: monster.y + Math.sign(y) * step,
      }));
    },
    cooldown: (apex) => (apex ? 4 : 6),
    stunFloor: (duration) => duration,
    resolve: (_run, _monster, cells) => cells,
  },
  lion: {
    attackCells: (_run, _monster, paths, distance) =>
      distance >= 2 && distance <= 3
        ? paths.order.filter(
            (p) => (paths.distances.get(coordKey(p)) ?? Infinity) <= 3
          )
        : [],
    cooldown: (apex) => (apex ? 3 : 5),
    stunFloor: (duration, apex) => (apex ? Math.max(duration, 1500) : duration),
    resolve: (run, monster, cells) => {
      const kit = run.kit;
      if (!kit) return [];
      const hit = cells.some((cell) => sameCoord(cell, run.player));
      if (hit && !blockHit(run) && !consumeFrostWard(run)) {
        if (kit.sureFootUntil <= run.timeMs) {
          const roarMs = run.rules.CHASE_REBALANCE
            ? kit.cast.runner === 'knight'
              ? 300
              : 600
            : kit.cast.runner === 'knight'
              ? 280
              : 560;
          run.lockUntil = Math.max(run.lockUntil, run.timeMs + roarMs);
          kit.cue = { kind: 'roarHit', at: run.timeMs };
        } else if (run.rules.CHASE_REBALANCE) {
          awardStyle(run, 'UNSTOPPABLE', 120, 'resist', { resetCooldown: true });
        }
      } else if (
        !hit &&
        run.rules.CHASE_REBALANCE &&
        manhattan(run.player, monster) <= 5
      ) {
        awardStyle(run, 'DODGED', 120, 'dodge', { resetCooldown: true });
      }
      return [];
    },
  },
  tiger: {
    attackCells: (run, monster, paths, distance) => {
      const recent = run.moves.at(-1);
      if (
        distance < 2 ||
        distance > 4 ||
        !recent ||
        run.timeMs - recent.timeMs > 1000 ||
        hunterCanSee(
          run.maze,
          monster,
          run.player,
          4,
          false,
          run.kit?.breachedWalls
        )
      )
        return [];
      return routeTo(run.player, paths.previous).slice(1, 3);
    },
    cooldown: (apex) => (apex ? 3 : 5),
    stunFloor: (duration) => duration,
    resolve: (_run, _monster, cells) => cells,
  },
};

function attackCells(run: Run, monster: Coord, kind: Attack['kind']) {
  const paths = searchPaths(monster, (cell) => isWalkable(run, cell));
  const distance = paths.distances.get(coordKey(run.player)) ?? Infinity;
  return HUNTER_ATTACK_STRATEGIES[kind].attackCells(
    run,
    monster,
    paths,
    distance
  );
}

// A returned array consumes this beat. An empty array is the warning or a roar.
export function hunterSpecial(run: Run, monster: Coord): Coord[] | null {
  const kit = run.kit;
  if (!kit) return null;
  kit.turn++;
  const pending = kit.attack;
  if (pending) {
    kit.attack = null;
    kit.attackResolveAt = null;
    const apex = Boolean(run.rules.CHASE_REBALANCE && run.relics >= 3);
    const strategy = HUNTER_ATTACK_STRATEGIES[pending.kind];
    kit.specialReady = kit.turn + strategy.cooldown(apex);
    return strategy.resolve(run, monster, pending.cells);
  }
  if (kit.turn < kit.specialReady || run.hunt?.mode === 'cutoff') return null;
  const cells = attackCells(run, monster, kit.cast.hunter);
  if (!cells.length) return null;
  kit.attack = { kind: kit.cast.hunter, cells };
  if (
    run.rules.TACTICAL_REDESIGN > 0 &&
    !kit.firstThreatTelegraphUsed &&
    cells.some((c) => sameCoord(c, run.player))
  ) {
    kit.firstThreatTelegraphUsed = true;
    kit.attackResolveAt = run.timeMs + 800;
  }
  kit.cue = { kind: 'attack', at: run.timeMs };
  if (run.hunt) {
    run.hunt.mode = 'pursuit';
    run.hunt.target = run.player;
  }
  return [];
}
