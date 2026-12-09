import { isWalkable, torchRadius } from './arsenal.ts';
import { DELTAS } from './constants.ts';
import type { Run } from './engine.ts';
import { hunterPaces, type Hunter } from './loadout.ts';
import {
  adjacent,
  computeShadowcast,
  coordKey,
  hasLineOfSight as hunterCanSee,
  manhattan,
  sameCoord,
  searchPaths,
} from './maze.ts';
import type { Coord } from './types.ts';

export { hunterCanSee };

export type HuntMode = 'search' | 'pursuit' | 'cutoff' | 'recover';
export type Hunt = {
  mode: HuntMode;
  target: Coord | null;
  lastKnown: Coord | null;
  beat: number;
  pressure: number;
  nextCutoff: number;
  cutoffUntil: number;
};

export const startHunt = (): Hunt => ({
  mode: 'search',
  target: null,
  lastKnown: null,
  beat: 0,
  pressure: 0,
  nextCutoff: 0,
  cutoffUntil: 0,
});

export function stepToward(
  from: Coord,
  target: Coord,
  previous: ReadonlyMap<string, Coord>
) {
  let step = target;
  for (
    let before = previous.get(coordKey(step));
    before;
    before = previous.get(coordKey(step))
  ) {
    if (sameCoord(before, from)) return step;
    step = before;
  }
  return from;
}

type Paths = ReturnType<typeof searchPaths>;

function interception(
  run: Run,
  monster: Coord,
  paths: Paths,
  passable: (cell: Coord) => boolean
) {
  const last = run.moves.at(-1);
  if (!last || run.timeMs - last.timeMs > hunterPaces(run).base * 2)
    return null;
  const heading = DELTAS[last.direction];
  const direct = stepToward(monster, run.player, paths.previous);
  let previous = { x: run.player.x - heading.x, y: run.player.y - heading.y };
  let next = run.player;
  for (let lead = 1; lead <= 6; lead++) {
    const exits = adjacent(next).filter(
      (point) => !sameCoord(point, previous) && passable(point)
    );
    const straight = { x: 2 * next.x - previous.x, y: 2 * next.y - previous.y };
    const target =
      exits.find((point) => sameCoord(point, straight)) ??
      (exits.length === 1 ? exits[0] : undefined);
    if (!target || sameCoord(target, run.maze.exit)) return null;
    previous = next;
    next = target;
    if (lead < 2 || adjacent(target).filter(passable).length < 3) continue;
    const distance = paths.distances.get(coordKey(target));
    if (
      distance !== undefined &&
      distance >= 2 &&
      distance <= Math.min(6, lead + 3) &&
      !sameCoord(stepToward(monster, target, paths.previous), direct)
    )
      return { target, distance };
  }
  return null;
}

function lionGatekeeperStep(
  run: Run,
  monster: Coord,
  passable: (cell: Coord) => boolean
): Coord {
  const fromPlayer = searchPaths(run.player, passable).distances;
  const fromExit = searchPaths(run.maze.exit, passable).distances;
  const neighbors = adjacent(monster).filter(passable);
  let best = monster;
  let bestScore = Infinity;
  for (const neighbor of neighbors) {
    const key = coordKey(neighbor);
    const score =
      0.62 * (fromPlayer.get(key) ?? 99) + 0.38 * (fromExit.get(key) ?? 99);
    if (score < bestScore) {
      bestScore = score;
      best = neighbor;
    }
  }
  return best;
}

function tigerShadowStep(
  run: Run,
  monster: Coord,
  passable: (cell: Coord) => boolean
): Coord {
  const fromPlayer = searchPaths(run.player, passable).distances;
  const lit = computeShadowcast(
    run.maze,
    run.player,
    torchRadius(run),
    run.kit?.breachedWalls
  );
  const neighbors = adjacent(monster).filter(passable);
  let best = monster;
  let bestScore = Infinity;
  for (const neighbor of neighbors) {
    const cell = run.maze.grid[neighbor.y]?.[neighbor.x];
    const penalty = cell && lit.has(cell) ? 2.5 : 0;
    const score = (fromPlayer.get(coordKey(neighbor)) ?? 99) + penalty;
    if (score < bestScore) {
      bestScore = score;
      best = neighbor;
    }
  }
  return best;
}

export type HunterPursuitStrategy = Readonly<{
  cutoffMinDistance: (apex: boolean) => number;
  cutoffCooldown: (apex: boolean) => number;
  pursuitStep?: (
    run: Run,
    monster: Coord,
    passable: (cell: Coord) => boolean,
    context: { frenzy: boolean; distance: number; sees: boolean }
  ) => Coord | null;
}>;

export const HUNTER_PURSUIT_STRATEGIES: Readonly<
  Record<Hunter, HunterPursuitStrategy>
> = {
  wolf: {
    cutoffMinDistance: (apex) => (apex ? 2 : 3),
    cutoffCooldown: (apex) => (apex ? 2 : 3),
  },
  lion: {
    cutoffMinDistance: () => 3,
    cutoffCooldown: () => 3,
    pursuitStep: (run, monster, passable, { frenzy, distance }) =>
      frenzy && distance >= 3
        ? lionGatekeeperStep(run, monster, passable)
        : null,
  },
  tiger: {
    cutoffMinDistance: () => 3,
    cutoffCooldown: () => 3,
    pursuitStep: (run, monster, passable, { distance, sees }) =>
      distance >= 3 && !sees ? tigerShadowStep(run, monster, passable) : null,
  },
};

export function hunterStep(
  run: Run,
  monster: Coord,
  hunt: Hunt,
  forced = false
): Coord {
  const passable = (cell: Coord) => isWalkable(run, cell);
  const paths = searchPaths(monster, passable);
  const distance = paths.distances.get(coordKey(run.player)) ?? Infinity;
  const { HUNTER_SIGHT_TILES: sight, HUNTER_HEARING_TILES: hearing } =
    run.rules;
  const { base } = hunterPaces(run);
  const frenzy =
    run.rules.CHASE_REBALANCE > 0 &&
    run.rules.EXIT_RELIC_GOAL > 0 &&
    run.relics >= run.rules.EXIT_RELIC_GOAL;
  const beacon = Boolean(run.kit && run.timeMs < run.kit.beaconUntil);
  const effectiveHearing = frenzy
    ? Math.max(hearing, 8)
    : hearing + (run.rules.CHASE_REBALANCE && run.relics > 0 ? 1 : 0);
  const sees = hunterCanSee(
    run.maze,
    monster,
    run.player,
    sight,
    false,
    run.kit?.breachedWalls
  );
  const heardMove = run.moves.at(-1);
  const previousMove = run.moves.at(-2);
  const noise = run.timeline.at(-1);
  const loud = noise === 'relic' || noise === 'mud';
  const hears =
    beacon ||
    (heardMove !== undefined &&
      run.timeMs - heardMove.timeMs <= base * (loud || frenzy ? 2 : 1) &&
      distance <= effectiveHearing + (loud ? 3 : 0)) ||
    (frenzy && distance <= 6);
  const enraged = run.timeMs < run.enrageUntil || (frenzy && run.relics >= 4);

  if (forced) {
    // Stepping in mud still grants one immediate chase step without spending a beat.
    hunt.lastKnown = run.player;
    return stepToward(monster, run.player, paths.previous);
  }

  hunt.beat++;
  if (sees || hears || distance <= 1) hunt.lastKnown = run.player;
  if (
    hunt.mode === 'cutoff' &&
    hunt.target &&
    hunt.beat <= hunt.cutoffUntil &&
    distance > 1 &&
    !sameCoord(monster, hunt.target)
  ) {
    hunt.pressure++;
    return stepToward(monster, hunt.target, paths.previous);
  }

  if (!enraged && hunt.pressure >= run.rules.HUNTER_PRESSURE_BEATS) {
    hunt.mode = 'recover';
    hunt.pressure = 0;
    hunt.target = null;
    return monster;
  }

  if (sees || hears || distance <= 1) {
    const heading = heardMove ? DELTAS[heardMove.direction] : { x: 0, y: 0 };
    const back = { x: run.player.x - heading.x, y: run.player.y - heading.y };
    const heardTrail =
      hears &&
      previousMove &&
      run.timeMs - previousMove.timeMs <= base * 2 &&
      (paths.distances.get(coordKey(back)) ?? Infinity) <= hearing;
    const apex = run.rules.APEX_EDITION > 0;
    const pursuit = run.kit
      ? HUNTER_PURSUIT_STRATEGIES[run.kit.cast.hunter]
      : null;
    const cut =
      (sees || heardTrail || beacon) &&
      distance >= (pursuit ? pursuit.cutoffMinDistance(apex) : 3) &&
      hunt.beat >= hunt.nextCutoff
        ? interception(run, monster, paths, passable)
        : null;
    hunt.pressure++;
    if (cut) {
      hunt.mode = 'cutoff';
      hunt.target = cut.target;
      hunt.cutoffUntil = hunt.beat + cut.distance;
      hunt.nextCutoff =
        hunt.cutoffUntil + (pursuit ? pursuit.cutoffCooldown(apex) : 3);
      return monster;
    }
    hunt.mode = 'pursuit';
    hunt.target = run.player;
    if (apex && pursuit?.pursuitStep) {
      const tactical = pursuit.pursuitStep(run, monster, passable, {
        frenzy,
        distance,
        sees,
      });
      if (tactical) return tactical;
    }
    return stepToward(monster, run.player, paths.previous);
  }

  const previousSearch = hunt.mode === 'search' ? hunt.target : null;
  hunt.mode = 'search';
  hunt.pressure = 0;
  if (hunt.lastKnown && sameCoord(monster, hunt.lastKnown))
    hunt.lastKnown = null;
  const remembered = hunt.lastKnown ?? previousSearch;
  if (remembered && !sameCoord(monster, remembered)) {
    hunt.target = remembered;
  } else {
    const options = paths.order.filter((cell) => {
      const distance = manhattan(monster, cell);
      return (
        distance >= 3 &&
        distance <= 6 &&
        adjacent(cell).filter(passable).length >= 3
      );
    });
    hunt.target =
      (options.length
        ? options[(hunt.beat - 1) % options.length]
        : paths.order.at(-1)) ?? monster;
  }
  return stepToward(monster, hunt.target, paths.previous);
}
