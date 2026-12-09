import { DELTAS, DIRECTIONS, rulesForDate, type Rules } from './constants.ts';
import {
  applyAbility,
  applyMud,
  awardStyle,
  blockHit,
  breachLanding,
  checkAttackDodge,
  checkCloseCall,
  checkWolfCrash,
  clearHunterAttack,
  consumeFrostWard,
  createLoadout,
  flareRadius,
  hunterSpecial,
  isWalkable,
  MAX_LOADOUT_TIME_MS,
  MAX_RUN_ACTIONS,
  moveDelay,
  pickup,
  syncSkillRecharge,
  type Loadout,
} from './arsenal.ts';
import { hunterStep, startHunt, stepToward, type Hunt } from './hunter.ts';
import { hunterPaces, type Ability, type Runner } from './loadout.ts';
import {
  coordKey,
  hasLineOfSight,
  isPath,
  manhattan,
  sameCoord,
  searchPaths,
} from './maze.ts';
import type {
  Coord,
  DailyMaze,
  Direction,
  EventType,
  RunStatus,
} from './types.ts';

export type Move = Readonly<{ direction: Direction; timeMs: number }>;
export type RunAction = Move | Readonly<{ ability: Ability; timeMs: number }>;
export type Outcome = 'escaped' | 'caught';
export type TimelineEvent =
  'step' | 'relic' | 'mud' | 'flare' | 'stun' | Outcome;

export type Run = {
  readonly maze: DailyMaze;
  readonly rules: Rules;
  status: RunStatus;
  player: Coord;
  monster: Coord | null;
  hunt: Hunt | null;
  kit: Loadout | null;
  spawnedAt: number | null;
  timeMs: number;
  monsterProgress: number;
  lockUntil: number;
  enrageUntil: number;
  stunUntil: number;
  flareUntil: number;
  relics: number;
  readonly moves: Move[];
  readonly actions: RunAction[];
  readonly visited: Set<string>;
  readonly consumed: Set<string>;
  readonly timeline: TimelineEvent[];
};

export function createRun(
  maze: DailyMaze,
  rules = rulesForDate(maze.dateKey),
  runner: Runner = 'knight'
): Run {
  const kit = rules.LOADOUT_ENABLED
    ? createLoadout(maze.dateKey, runner, rules)
    : null;
  if (kit) {
    kit.lastDir =
      DIRECTIONS.find((dir) => {
        const d = DELTAS[dir];
        return isPath(maze, { x: maze.start.x + d.x, y: maze.start.y + d.y });
      }) ?? 'east';
  }
  return {
    maze,
    rules,
    status: 'idle',
    player: maze.start,
    monster: null,
    hunt: null,
    kit,
    spawnedAt: null,
    timeMs: 0,
    monsterProgress: 0,
    lockUntil: 0,
    enrageUntil: 0,
    stunUntil: 0,
    flareUntil: 0,
    relics: 0,
    moves: [],
    actions: [],
    visited: new Set([coordKey(maze.start)]),
    consumed: new Set(),
    timeline: [],
  };
}

function finish(run: Run, outcome: Outcome) {
  run.status = outcome;
  run.timeline.push(outcome);
}

function chase(run: Run, forced = false) {
  if (!run.monster) return;
  if (forced && run.kit?.attack) {
    run.kit.attack = null;
    run.kit.attackResolveAt = null;
    run.kit.specialReady = run.kit.turn + 4;
  }
  const special = forced ? null : hunterSpecial(run, run.monster);
  if (special) {
    let movedAll = true;
    for (const cell of special) {
      if (!isWalkable(run, cell) || manhattan(run.monster, cell) !== 1) {
        movedAll = false;
        break;
      }
      if (!moveHunter(run, cell)) {
        movedAll = false;
        break;
      }
    }
    if (special.length && !checkWolfCrash(run, special, movedAll)) {
      checkAttackDodge(run, special);
    }
    return;
  }
  let next: Coord;
  if (run.hunt) {
    next = hunterStep(run, run.monster, run.hunt, forced);
  } else {
    const { previous } = searchPaths(
      run.monster,
      (cell) => isWalkable(run, cell),
      run.player
    );
    next = stepToward(run.monster, run.player, previous);
  }
  moveHunter(run, next);
}

function moveHunter(run: Run, cell: Coord) {
  const hits = sameCoord(cell, run.player);
  if (
    hits &&
    (blockHit(run) ||
      (run.rules.ACTION_OVERHAUL > 0 && consumeFrostWard(run)))
  ) {
    return false;
  }
  run.monster = cell;
  if (hits) {
    finish(run, 'caught');
    return false;
  }
  if (run.rules.ACTION_OVERHAUL > 0 || run.rules.TACTICAL_REDESIGN > 0) {
    const key = coordKey(cell);
    const tile = run.maze.grid[cell.y]?.[cell.x];
    if (tile?.event === 'mud' && !run.consumed.has(key)) {
      run.consumed.add(key);
      if (run.kit) run.kit.hunterBogged = true;
      clearHunterAttack(run, 1200, false);
      awardStyle(run, 'BOGGED HUNTER', 150, 'bogged', { resetCooldown: true });
    }
  }
  return true;
}

function spawn(run: Run) {
  let spawnPoint: Coord | undefined = run.maze.start;
  if (manhattan(run.player, run.maze.start) < 2) {
    const { order, distances } = searchPaths(run.player, (cell) =>
      isPath(run.maze, cell)
    );
    const candidates = order.filter(
      (cell) => distances.get(coordKey(cell)) === 3
    );
    spawnPoint =
      candidates.find((cell) => run.visited.has(coordKey(cell))) ??
      candidates[0];
  }
  if (spawnPoint) {
    run.monster = spawnPoint;
    if (run.rules.HUNTER_SIGHT_TILES > 0) run.hunt = startHunt();
    run.spawnedAt = run.timeMs;
  }
}

export function advanceRun(run: Run, timeMs: number) {
  if (
    run.status !== 'playing' ||
    !Number.isSafeInteger(timeMs) ||
    timeMs <= run.timeMs
  )
    return;
  if (run.kit) timeMs = Math.min(timeMs, MAX_LOADOUT_TIME_MS);
  if (!run.monster) {
    run.timeMs = timeMs;
    syncSkillRecharge(run, run.timeMs);
    if (run.kit && timeMs === MAX_LOADOUT_TIME_MS) finish(run, 'caught');
    return;
  }
  const { base, enraged } = hunterPaces(run);
  // Store integer units of the full beat so a change of pace preserves progress.
  const beat = base * enraged;
  while (run.status === 'playing' && run.timeMs < timeMs) {
    if (run.timeMs < run.stunUntil) {
      run.timeMs = Math.min(timeMs, run.stunUntil);
      syncSkillRecharge(run, run.timeMs);
      continue;
    }
    if (run.kit?.attack && run.kit.attackResolveAt !== null) {
      const resolveAt = run.kit.attackResolveAt;
      if (timeMs < resolveAt) {
        run.timeMs = timeMs;
        break;
      }
      run.timeMs = resolveAt;
      run.kit.attackResolveAt = null;
      chase(run);
      continue;
    }
    const isEnraged = run.timeMs < run.enrageUntil;
    const rate = isEnraged ? base : enraged;
    const nextTick =
      run.timeMs + Math.ceil((beat - run.monsterProgress) / rate);
    const end = Math.min(
      timeMs,
      nextTick,
      isEnraged ? run.enrageUntil : timeMs
    );
    run.monsterProgress += (end - run.timeMs) * rate;
    run.timeMs = end;
    syncSkillRecharge(run, run.timeMs);
    if (end === nextTick) {
      run.monsterProgress -= beat;
      chase(run);
      syncSkillRecharge(run, run.timeMs);
    }
  }
  if (run.kit && run.status === 'playing' && timeMs === MAX_LOADOUT_TIME_MS)
    finish(run, 'caught');
}

export const TILE_EVENT_HANDLERS: Readonly<
  Record<Exclude<EventType, 'none' | 'exit'>, (run: Run, now: number) => void>
> = {
  relic: (run, now) => {
    const beforePace = hunterPaces(run);
    const oldBeat = beforePace.base * beforePace.enraged;
    run.relics++;
    const afterPace = hunterPaces(run);
    const newBeat = afterPace.base * afterPace.enraged;
    if (newBeat !== oldBeat && oldBeat > 0) {
      run.monsterProgress = Math.min(
        newBeat - 1,
        Math.max(0, Math.floor((run.monsterProgress * newBeat) / oldBeat))
      );
    }
    pickup(run, 'relic');
    run.enrageUntil = Math.max(
      run.enrageUntil,
      now + run.rules.MONSTER_ENRAGE_DURATION_MS
    );
  },
  stun: (run, now) => {
    if (run.kit) {
      pickup(run, 'stun');
      return;
    }
    run.stunUntil = Math.max(run.stunUntil, now + run.rules.STUN_DURATION_MS);
  },
  flare: (run, now) => {
    if (run.kit) {
      pickup(run, 'flare');
      return;
    }
    run.flareUntil = Math.max(run.flareUntil, now + run.rules.FLARE_DURATION_MS);
  },
  mud: (run, now) => {
    if (run.rules.ACTION_OVERHAUL > 0 && run.kit?.boon === 'torch') {
      awardStyle(run, 'MUD PURGED', 60, 'purge', { preserveSameTickCue: true });
      return;
    }
    if (consumeFrostWard(run)) return;
    const mudLock = applyMud(run);
    run.lockUntil = now + mudLock;
    const resisted = Boolean(
      run.rules.CHASE_REBALANCE && run.kit && mudLock === 0
    );
    if (resisted) {
      awardStyle(run, 'UNSTOPPABLE', 120, 'resist', { resetCooldown: true });
    }
    if (!resisted && run.monster && now >= run.stunUntil) {
      for (
        let step = 0;
        step < run.rules.MUD_EXTRA_STEPS && run.status === 'playing';
        step++
      )
        chase(run, true);
    }
  },
};

function trigger(run: Run, event: Exclude<EventType, 'exit'>) {
  const key = coordKey(run.player);
  if (event === 'none' || run.consumed.has(key)) {
    run.timeline.push('step');
    return;
  }
  if (
    run.rules.TACTICAL_REDESIGN > 0 &&
    run.kit &&
    ((event === 'flare' && run.kit.flare) || (event === 'stun' && run.kit.flash))
  ) {
    run.timeline.push('step');
    return;
  }
  run.consumed.add(key);
  run.timeline.push(event);
  TILE_EVENT_HANDLERS[event](run, run.timeMs);
}

export function isLitByFlare(run: Run, cell: Coord): boolean {
  return (
    run.timeMs < run.flareUntil &&
    hasLineOfSight(
      run.maze,
      run.player,
      cell,
      flareRadius(run),
      true,
      run.kit?.breachedWalls
    )
  );
}

export function moveRun(
  run: Run,
  direction: Direction,
  timeMs: number
): boolean {
  if (!Number.isSafeInteger(timeMs) || timeMs < run.timeMs) return false;
  advanceRun(run, timeMs);
  if (run.status !== 'idle' && run.status !== 'playing') return false;
  const last = run.moves.at(-1);
  if (
    run.timeMs < run.lockUntil ||
    (last && run.timeMs < last.timeMs + moveDelay(run))
  )
    return false;

  const delta = DELTAS[direction];
  let next = { x: run.player.x + delta.x, y: run.player.y + delta.y };
  const breach = !isWalkable(run, next)
    ? breachLanding(run, run.player, direction)
    : null;
  if (!isWalkable(run, next) && !breach) return false;
  if (breach && run.kit) {
    run.kit.breachedWalls.add(coordKey(breach.wall));
    run.kit.canBreach = false;
    next = breach.landing;
  }
  const cell = run.maze.grid[next.y]?.[next.x];
  if (!cell) return false;

  run.status = 'playing';
  const from = run.player;
  run.player = next;
  if (run.kit) run.kit.lastDir = direction;
  const move = { direction, timeMs: run.timeMs };
  run.moves.push(move);
  if (run.kit) run.actions.push(move);
  if (cell.kind === 'path') run.visited.add(coordKey(next));
  if (run.monster && sameCoord(run.monster, next)) {
    if (
      blockHit(run) ||
      (run.rules.ACTION_OVERHAUL > 0 && consumeFrostWard(run))
    ) {
      if (sameCoord(run.monster, next)) run.monster = from;
    } else {
      finish(run, 'caught');
      return true;
    }
  }
  if (cell.event === 'exit') {
    if (run.relics >= run.rules.EXIT_RELIC_GOAL) finish(run, 'escaped');
    else {
      run.timeline.push('step');
      if (run.kit) run.kit.cue = { kind: 'sealed', at: run.timeMs };
    }
  } else trigger(run, cell.event);
  if (run.status === 'playing' && breach) {
    awardStyle(run, 'BREACH', 150, 'breach', { preserveSameTickCue: true });
  }
  if (run.status === 'playing') checkCloseCall(run, from);
  if (
    run.status === 'playing' &&
    run.moves.length === run.rules.MONSTER_SPAWN_STEP
  )
    spawn(run);
  return true;
}

function traverseStep(run: Run, next: Coord, skipMud: boolean) {
  if (run.status !== 'playing') return;
  const cell = run.maze.grid[next.y]?.[next.x];
  if (!cell) return;
  run.player = next;
  if (cell.kind === 'path') run.visited.add(coordKey(next));
  if (cell.event === 'exit') {
    if (run.relics >= run.rules.EXIT_RELIC_GOAL) finish(run, 'escaped');
    else {
      run.timeline.push('step');
      if (run.kit) run.kit.cue = { kind: 'sealed', at: run.timeMs };
    }
  } else if (cell.event === 'mud' && skipMud) {
    run.timeline.push('step');
  } else {
    trigger(run, cell.event);
  }
}

export function activateAbility(run: Run, ability: Ability, timeMs: number) {
  if (
    !run.kit ||
    run.status !== 'playing' ||
    !Number.isSafeInteger(timeMs) ||
    timeMs < run.timeMs
  )
    return false;
  advanceRun(run, timeMs);
  if (
    !applyAbility(run, ability, (next, skipMud) =>
      traverseStep(run, next, skipMud)
    )
  )
    return false;
  run.actions.push({ ability, timeMs: run.timeMs });
  return true;
}

export function replayActions(run: Run, actions: readonly RunAction[]) {
  const first = actions[0];
  if (!first || !('direction' in first) || first.timeMs !== 0) return false;
  if (run.kit && actions.length > MAX_RUN_ACTIONS) return false;
  for (const action of actions) {
    if (run.kit && action.timeMs > MAX_LOADOUT_TIME_MS) return false;
    const accepted =
      'direction' in action
        ? moveRun(run, action.direction, action.timeMs)
        : activateAbility(run, action.ability, action.timeMs);
    if (!accepted) return false;
  }
  return true;
}
