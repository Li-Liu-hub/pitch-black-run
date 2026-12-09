import { flareRadius, isWalkable, torchRadius } from '../../shared/arsenal.ts';
import { isLitByFlare, type Run } from '../../shared/engine.ts';
import {
  computeShadowcast,
  coordKey,
  hasLineOfSight,
  manhattan,
  searchPaths,
} from '../../shared/maze.ts';
import type { Coord, MazeCell, RelicTier } from '../../shared/types.ts';

const lightCache = new WeakMap<
  Run,
  {
    player: Coord;
    flare: boolean;
    boon: string | null;
    breachedCount: number;
    tiles: ReadonlySet<MazeCell>;
  }
>();

const exploredCache = new WeakMap<
  Run,
  {
    visitedCount: number;
    player: Coord;
    flare: boolean;
    boon: string | null;
    breachedCount: number;
    tiles: Set<MazeCell>;
  }
>();

function illuminateFrom(
  run: Run,
  origin: Coord,
  radius: number,
  target: Set<MazeCell>
) {
  const { maze } = run;
  const breached = run.kit?.breachedWalls;
  if (run.rules.APEX_EDITION) {
    for (const cell of computeShadowcast(maze, origin, radius, breached)) {
      target.add(cell);
    }
    return;
  }
  for (let y = origin.y - radius; y <= origin.y + radius; y++) {
    for (let x = origin.x - radius; x <= origin.x + radius; x++) {
      const cell = maze.grid[y]?.[x];
      if (!cell) continue;
      if (
        manhattan(origin, cell) <= 1 ||
        hasLineOfSight(maze, origin, cell, radius, true, breached)
      )
        target.add(cell);
    }
  }
}

export function litTiles(run: Run): ReadonlySet<MazeCell> {
  const { maze, player } = run;
  const flare = run.timeMs < run.flareUntil;
  const boon = run.kit?.boon ?? null;
  const breachedCount = run.kit?.breachedWalls.size ?? 0;
  const cached = lightCache.get(run);
  if (
    cached?.player === player &&
    cached.flare === flare &&
    cached.boon === boon &&
    cached.breachedCount === breachedCount
  )
    return cached.tiles;
  const baseRadius = torchRadius(run);
  const radius = flare ? Math.max(baseRadius, flareRadius(run)) : baseRadius;
  const tiles = new Set<MazeCell>();
  if (baseRadius <= 1 && !run.rules.APEX_EDITION) {
    for (let y = player.y - radius; y <= player.y + radius; y++) {
      for (let x = player.x - radius; x <= player.x + radius; x++) {
        const cell = maze.grid[y]?.[x];
        if (cell && (manhattan(player, cell) <= 1 || isLitByFlare(run, cell)))
          tiles.add(cell);
      }
    }
  } else {
    illuminateFrom(run, player, radius, tiles);
  }
  lightCache.set(run, { player, flare, boon, breachedCount, tiles });
  return tiles;
}

export function exploredTiles(run: Run): ReadonlySet<MazeCell> {
  if (run.rules.TORCH_RADIUS_TILES <= 1) return new Set();
  const flare = run.timeMs < run.flareUntil;
  const boon = run.kit?.boon ?? null;
  const breachedCount = run.kit?.breachedWalls.size ?? 0;
  const cached = exploredCache.get(run);
  if (
    cached &&
    cached.player === run.player &&
    cached.flare === flare &&
    cached.boon === boon &&
    cached.breachedCount === breachedCount &&
    cached.visitedCount === run.visited.size
  )
    return cached.tiles;
  const tiles = cached?.tiles ?? new Set<MazeCell>();
  if (!cached) {
    const baseRadius = torchRadius(run);
    for (const key of run.visited) {
      const [x, y] = key.split(',').map(Number);
      if (x !== undefined && y !== undefined)
        illuminateFrom(run, { x, y }, baseRadius, tiles);
    }
  }
  for (const cell of litTiles(run)) tiles.add(cell);
  exploredCache.set(run, {
    visitedCount: run.visited.size,
    player: run.player,
    flare,
    boon,
    breachedCount,
    tiles,
  });
  return tiles;
}

export function eventVisibility(
  run: Run,
  cell: MazeCell
): 'none' | 'hint' | 'full' {
  if (
    cell.event === 'none' ||
    cell.event === 'exit' ||
    run.consumed.has(coordKey(cell))
  )
    return 'none';
  if (isLitByFlare(run, cell)) return 'full';
  if (run.rules.TORCH_RADIUS_TILES > 1) {
    return litTiles(run).has(cell) ? 'full' : 'none';
  }
  return manhattan(run.player, cell) === 1 ? 'hint' : 'none';
}

export type DarkRelicGlint = Readonly<{ cell: MazeCell; tier: RelicTier }>;

export function darkRelicGlints(run: Run): DarkRelicGlint[] {
  if (run.rules.TORCH_RADIUS_TILES <= 1) return [];
  const lit = litTiles(run);
  const flare = run.timeMs < run.flareUntil;
  const range = flare ? Math.max(6, flareRadius(run)) : 5;
  const glints: DarkRelicGlint[] = [];
  for (const row of run.maze.grid) {
    for (const cell of row) {
      const key = coordKey(cell);
      if (
        cell.event === 'relic' &&
        !run.consumed.has(key) &&
        !lit.has(cell) &&
        manhattan(run.player, cell) <= range
      ) {
        glints.push({
          cell,
          tier: run.maze.relicTiers?.[key] ?? 'gold',
        });
      }
    }
  }
  return glints;
}

const LEGACY_HEARTBEAT_MS = [0, 380, 600, 900];
const TUNED_HEARTBEAT_MS = [0, 340, 500, 720, 960];

export type Threat = {
  steps: number;
  period: number;
  angle: number;
};

const threatCache = new WeakMap<
  Run,
  {
    player: Coord;
    monster: Coord;
    breachedCount: number;
    value: Threat | null;
    pathSteps: number;
  }
>();

function hunterPathDistance(run: Run): number {
  if (!run.monster) return Infinity;
  const breachedCount = run.kit?.breachedWalls.size ?? 0;
  const cached = threatCache.get(run);
  if (
    cached?.player === run.player &&
    cached.monster === run.monster &&
    cached.breachedCount === breachedCount
  )
    return cached.pathSteps;
  const steps =
    searchPaths(
      run.monster,
      (point) => isWalkable(run, point),
      run.player
    ).distances.get(coordKey(run.player)) ?? Infinity;
  const warnDist = run.rules.HEARTBEAT_WARN_DIST;
  const table = warnDist > 3 ? TUNED_HEARTBEAT_MS : LEGACY_HEARTBEAT_MS;
  const value =
    run.status === 'playing' && steps > 0 && steps <= warnDist
      ? {
          steps,
          period: table[steps] ?? table.at(-1)!,
          angle: Math.atan2(
            run.monster.y - run.player.y,
            run.monster.x - run.player.x
          ),
        }
      : null;
  threatCache.set(run, {
    player: run.player,
    monster: run.monster,
    breachedCount,
    value,
    pathSteps: steps,
  });
  return steps;
}

export function threat(run: Run): Threat | null {
  if (!run.monster || run.status !== 'playing') return null;
  hunterPathDistance(run);
  return threatCache.get(run)?.value ?? null;
}

export function hunterDarkSense(
  run: Run
): { cell: Coord; steps: number; enraged: boolean } | null {
  if (
    !run.monster ||
    run.status !== 'playing' ||
    run.rules.TORCH_RADIUS_TILES <= 1
  )
    return null;
  const monsterCell = run.maze.grid[run.monster.y]?.[run.monster.x];
  if (monsterCell && litTiles(run).has(monsterCell)) return null;
  const enraged = run.timeMs < run.enrageUntil;
  const flare = run.timeMs < run.flareUntil;
  const maxRange = flare ? 8 : enraged ? 7 : 5;
  const steps = hunterPathDistance(run);
  if (steps <= maxRange) return { cell: run.monster, steps, enraged };
  return null;
}

export const VFX_CAPS = Object.freeze({
  particles: 96,
  floats: 16,
  rings: 12,
  afterimages: 16,
});

export function trimVfxPool<T>(items: T[], limit: number) {
  if (items.length > limit) items.splice(0, items.length - limit);
}

export function decayTraumaLevel(
  trauma: number,
  lastAt: number,
  now: number,
  decayPerSec = 2.6,
  maxDtSec = 0.1
): number {
  if (lastAt <= 0 || trauma <= 0) return trauma;
  const dt = Math.min(maxDtSec, Math.max(0, (now - lastAt) / 1000));
  return Math.max(0, trauma - dt * decayPerSec);
}

export function stepZoomPunch(
  zoom: number,
  lastAt: number,
  now: number,
  rate = 14,
  maxDtSec = 0.1
): number {
  if (Math.abs(zoom) < 0.001) return 0;
  if (lastAt <= 0) return zoom;
  const dt = Math.min(maxDtSec, Math.max(0, (now - lastAt) / 1000));
  const next = zoom * Math.exp(-dt * rate);
  return Math.abs(next) < 0.001 ? 0 : next;
}
