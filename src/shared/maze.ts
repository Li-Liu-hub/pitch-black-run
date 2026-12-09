import { DELTAS, DIRECTIONS, rulesForDate, type Rules } from './constants.ts';
import {
  adjacent,
  computeShadowcast,
  coordKey,
  hasLineOfSight,
  isPath,
  manhattan,
  routeTo,
  sameCoord,
  searchPaths,
} from './grid.ts';
import { mulberry32, seedForDate, shuffled, type Random } from './prng.ts';
import type {
  Coord,
  DailyMaze,
  EventType,
  MazeCell,
  RelicTier,
  RoomTheme,
  SignKind,
} from './types.ts';

export {
  adjacent,
  computeShadowcast,
  coordKey,
  hasLineOfSight,
  isPath,
  manhattan,
  routeTo,
  sameCoord,
  searchPaths,
};

function scanInterior(size: number): Coord[] {
  return Array.from({ length: (size - 2) ** 2 }, (_, index) => ({
    x: (index % (size - 2)) + 1,
    y: Math.floor(index / (size - 2)) + 1,
  }));
}

export function carveTree(
  size: number,
  start: Coord,
  random: Random
): Set<string> {
  const paths = new Set<string>();
  function visit(cell: Coord) {
    paths.add(coordKey(cell));
    for (const middle of shuffled(adjacent(cell), random)) {
      const next = { x: 2 * middle.x - cell.x, y: 2 * middle.y - cell.y };
      if (
        next.x < 1 ||
        next.y < 1 ||
        next.x >= size - 1 ||
        next.y >= size - 1 ||
        paths.has(coordKey(next))
      )
        continue;
      paths.add(coordKey(middle));
      visit(next);
    }
  }
  visit(start);
  return paths;
}

export function braidCandidates(
  size: number,
  passable: (coord: Coord) => boolean
): Coord[] {
  return scanInterior(size).filter((cell) => {
    if (passable(cell)) return false;
    const [north, east, south, west] = adjacent(cell).map(passable);
    return (
      (north && south && !east && !west) || (east && west && !north && !south)
    );
  });
}

// Active-cell selection from Jamis Buck's public-domain Growing Tree algorithm.
// Keep the original backtracker for daily maps issued before the new edition.
function growTree(
  size: number,
  start: Coord,
  random: Random,
  randomPercent: number
) {
  const paths = new Set([coordKey(start)]);
  const active = [start];
  const newestChance = 1 - randomPercent / 100;
  while (active.length) {
    const index =
      random() < newestChance
        ? active.length - 1
        : Math.floor(random() * active.length);
    const cell = active[index]!;
    const options = adjacent(cell).flatMap((middle) => {
      const next = { x: 2 * middle.x - cell.x, y: 2 * middle.y - cell.y };
      if (
        next.x < 1 ||
        next.y < 1 ||
        next.x >= size - 1 ||
        next.y >= size - 1 ||
        paths.has(coordKey(next))
      )
        return [];
      return [{ middle, next }];
    });
    if (options.length === 0) {
      active.splice(index, 1);
      continue;
    }
    const { middle, next } = options[Math.floor(random() * options.length)]!;
    paths.add(coordKey(middle));
    paths.add(coordKey(next));
    active.push(next);
  }
  return paths;
}

function chooseMud(
  candidates: readonly Coord[],
  count: number,
  degrees: ReadonlyMap<string, number>
) {
  const chosen: Coord[] = [];
  function fill(from: number): boolean {
    if (chosen.length === count) return true;
    for (
      let index = from;
      index <= candidates.length - (count - chosen.length);
      index++
    ) {
      const cell = candidates[index]!;
      const narrow = degrees.get(coordKey(cell))! <= 2;
      if (
        narrow &&
        chosen.some(
          (other) =>
            manhattan(cell, other) === 1 && degrees.get(coordKey(other))! <= 2
        )
      )
        continue;
      chosen.push(cell);
      if (fill(index + 1)) return true;
      chosen.pop();
    }
    return false;
  }
  if (!fill(0)) throw new Error('Unable to place all mud events');
  return chosen;
}

type Room = { x: number; y: number; width: number; height: number };

// Open rooms share a component before the shuffled corridor edges are connected.
function carveRooms(size: number, count: number, random: Random) {
  const odd = scanInterior(size).filter(({ x, y }) => x % 2 && y % 2);
  const choices = odd.flatMap(({ x, y }) =>
    [
      [3, 3],
      [5, 3],
      [3, 5],
    ].flatMap(([width, height]) =>
      width &&
      height &&
      x + width < size &&
      y + height < size &&
      (x >= 5 || y >= 5)
        ? [{ x, y, width, height }]
        : []
    )
  );
  const rooms: Room[] = [];
  for (const room of shuffled(choices, random)) {
    if (
      rooms.every(
        (other) =>
          room.x + room.width < other.x ||
          other.x + other.width < room.x ||
          room.y + room.height < other.y ||
          other.y + other.height < room.y
      )
    )
      rooms.push(room);
    if (rooms.length === count) break;
  }
  if (rooms.length !== count) return null;

  const parents = Int32Array.from({ length: size * size }, (_, index) => index);
  const index = (x: number, y: number) => y * size + x;
  function root(id: number) {
    while (parents[id] !== id) {
      parents[id] = parents[parents[id]!]!;
      id = parents[id]!;
    }
    return id;
  }
  const paths = new Set(odd.map(coordKey));
  for (const room of rooms) {
    const start = index(room.x, room.y);
    for (let y = room.y; y < room.y + room.height; y++) {
      for (let x = room.x; x < room.x + room.width; x++) {
        paths.add(coordKey({ x, y }));
        parents[index(x, y)] = start;
      }
    }
  }
  const edges = odd.flatMap(({ x, y }) => [
    ...(x + 2 < size - 1
      ? [{ from: index(x, y), to: index(x + 2, y), x: x + 1, y }]
      : []),
    ...(y + 2 < size - 1
      ? [{ from: index(x, y), to: index(x, y + 2), x, y: y + 1 }]
      : []),
  ]);
  for (const edge of shuffled(edges, random)) {
    const from = root(edge.from);
    const to = root(edge.to);
    if (from === to) continue;
    parents[from] = to;
    paths.add(coordKey(edge));
  }
  paths.add('2,1');
  paths.add('1,2');
  return { paths, rooms };
}

const ROOM_THEMES: readonly RoomTheme[] = ['vault', 'mire', 'hub'];

function pruneDeadEnds(
  paths: Set<string>,
  size: number,
  start: Coord,
  random: Random
) {
  const passable = (cell: Coord) => paths.has(coordKey(cell));
  const deadEnds = () =>
    scanInterior(size).filter(
      (cell) =>
        passable(cell) &&
        !sameCoord(cell, start) &&
        adjacent(cell).filter(passable).length === 1
    );

  const tips = shuffled(deadEnds(), random);
  for (const tip of tips) {
    if (deadEnds().length <= 4) break;
    const onlyNeighbor = adjacent(tip).find(passable);
    const isLongSpur =
      onlyNeighbor && adjacent(onlyNeighbor).filter(passable).length === 2;
    if (!isLongSpur && deadEnds().length <= 6) continue;
    for (const dir of shuffled(DIRECTIONS, random)) {
      const d = DELTAS[dir];
      const wall = { x: tip.x + d.x, y: tip.y + d.y };
      const opposite = { x: tip.x + 2 * d.x, y: tip.y + 2 * d.y };
      if (
        wall.x <= 0 ||
        wall.x >= size - 1 ||
        wall.y <= 0 ||
        wall.y >= size - 1 ||
        manhattan(wall, start) <= 1 ||
        passable(wall) ||
        !passable(opposite)
      )
        continue;
      const [north, east, south, west] = adjacent(wall).map(passable);
      const validBraidWall =
        (north && south && !east && !west) ||
        (east && west && !north && !south);
      if (!validBraidWall) continue;
      const dist = searchPaths(tip, passable, opposite).distances.get(
        coordKey(opposite)
      );
      if (dist !== undefined && dist >= 4) {
        paths.add(coordKey(wall));
        break;
      }
    }
  }
}

// Count distinct tiles before the two shortest routes rejoin a shared corridor.
export function entranceRoutes(
  start: Coord,
  passable: (cell: Coord) => boolean
) {
  const branches = adjacent(start).filter(passable);
  if (branches.length !== 2) return null;
  const [first, second] = branches;
  return {
    east: searchPaths(
      start,
      (cell) => passable(cell) && !sameCoord(cell, second!)
    ),
    south: searchPaths(
      start,
      (cell) => passable(cell) && !sameCoord(cell, first!)
    ),
  };
}

export function meaningfulFork(
  exit: Coord,
  routes: NonNullable<ReturnType<typeof entranceRoutes>>
) {
  const key = coordKey(exit);
  const one = routes.east.distances.get(key);
  const two = routes.south.distances.get(key);
  if (one === undefined || two === undefined || Math.abs(one - two) > 8)
    return false;
  const a = routeTo(exit, routes.east.previous).map(coordKey);
  const b = routeTo(exit, routes.south.previous).map(coordKey);
  return (
    Math.min(
      a.filter((cell) => !b.includes(cell)).length,
      b.filter((cell) => !a.includes(cell)).length
    ) >= 5
  );
}

export type LayoutResult = {
  paths: Set<string>;
  exit?: Coord;
  fromStart?: ReturnType<typeof searchPaths>;
  roomThemes?: Readonly<Record<string, RoomTheme>>;
};

export type MazeLayoutStrategy = (
  dateKey: string,
  start: Coord,
  rules: Rules,
  random: Random
) => LayoutResult;

function applyCorridorBraid(paths: Set<string>, rules: Rules, random: Random) {
  const passable = (cell: Coord) => paths.has(coordKey(cell));
  const candidates = shuffled(
    braidCandidates(rules.MAZE_SIZE, passable),
    random
  );
  for (const cell of candidates.slice(
    0,
    Math.floor(candidates.length * rules.LOOP_BRAID_RATIO)
  ))
    paths.add(coordKey(cell));
}

const backtrackerLayout: MazeLayoutStrategy = (_dateKey, start, rules, random) => {
  const paths = carveTree(rules.MAZE_SIZE, start, random);
  applyCorridorBraid(paths, rules, random);
  return { paths };
};

const growingTreeLayout: MazeLayoutStrategy = (_dateKey, start, rules, random) => {
  const paths = growTree(
    rules.MAZE_SIZE,
    start,
    random,
    rules.GROWING_TREE_RANDOM_PERCENT
  );
  applyCorridorBraid(paths, rules, random);
  return { paths };
};

const chamberLayout: MazeLayoutStrategy = (dateKey, start, rules, random) => {
  for (let attempt = 0; attempt < 24; attempt++) {
    const carved = carveRooms(rules.MAZE_SIZE, rules.MAZE_ROOMS, random);
    if (!carved) continue;
    const { paths, rooms } = carved;
    const passable = (cell: Coord) => paths.has(coordKey(cell));
    const candidates = shuffled(
      braidCandidates(rules.MAZE_SIZE, passable),
      random
    );
    const quota = Math.floor(candidates.length * rules.LOOP_BRAID_RATIO);
    let opened = 0;
    // Short room loops come from the rooms themselves. Add routes that bypass a detour.
    for (const cell of candidates) {
      if (opened >= quota) break;
      const [first, second] = adjacent(cell).filter(passable);
      if (!first || !second) continue;
      const distance = searchPaths(first, passable, second).distances.get(
        coordKey(second)
      );
      if (distance !== undefined && distance >= 8) {
        paths.add(coordKey(cell));
        opened++;
      }
    }
    if (rules.APEX_EDITION) {
      pruneDeadEnds(paths, rules.MAZE_SIZE, start, random);
    }
    const routes = entranceRoutes(start, passable);
    if (!routes) continue;
    const fromStart = searchPaths(start, passable);
    const valid = shuffled(fromStart.order, random).filter((cell) => {
      const distance = fromStart.distances.get(coordKey(cell))!;
      return (
        distance >= rules.EXIT_MIN_DIST &&
        distance <= rules.EXIT_MAX_DIST &&
        meaningfulFork(cell, routes)
      );
    });
    const exit = valid[0];
    if (exit) {
      let roomThemes: Readonly<Record<string, RoomTheme>> | undefined;
      if (rules.APEX_EDITION) {
        const themes: Record<string, RoomTheme> = {};
        rooms.forEach((room, idx) => {
          const theme = ROOM_THEMES[idx % ROOM_THEMES.length]!;
          for (let y = room.y; y < room.y + room.height; y++) {
            for (let x = room.x; x < room.x + room.width; x++) {
              themes[coordKey({ x, y })] = theme;
            }
          }
        });
        roomThemes = Object.freeze(themes);
      }
      return {
        paths,
        exit,
        fromStart,
        ...(roomThemes ? { roomThemes } : {}),
      };
    }
  }
  throw new Error(`No qualifying room layout for ${dateKey}`);
};

export function selectLayoutStrategy(rules: Rules): MazeLayoutStrategy {
  if (rules.MAZE_ROOMS > 0) return chamberLayout;
  if (rules.GROWING_TREE_RANDOM_PERCENT > 0) return growingTreeLayout;
  return backtrackerLayout;
}

type SmartPlacementInput = {
  dateKey: string;
  rules: Rules;
  eligible: readonly Coord[];
  passable: (cell: Coord) => boolean;
  fromStart: ReadonlyMap<string, number>;
  fromExit: ReadonlyMap<string, number>;
  optimalSteps: number;
  degrees: ReadonlyMap<string, number>;
  safeRoute: ReadonlySet<string> | null;
  roomThemes: Readonly<Record<string, RoomTheme>> | undefined;
  events: Map<string, EventType>;
  available: () => Coord[];
};

function bandBonus(val: number, lo: number, hi: number, weight: number): number {
  if (val >= lo && val <= hi) return weight;
  const dist = val < lo ? lo - val : val - hi;
  return -dist * (weight / 4);
}

function placeSmartEvents({
  dateKey,
  rules,
  eligible,
  passable,
  fromStart,
  fromExit,
  optimalSteps,
  degrees,
  safeRoute,
  roomThemes,
  events,
  available,
}: SmartPlacementInput) {
  const isOffRoute = (cell: Coord) => {
    const key = coordKey(cell);
    return fromStart.get(key)! + fromExit.get(key)! > optimalSteps;
  };
  if (
    eligible.filter(isOffRoute).length < rules.MIN_OFF_ROUTE_RELICS ||
    eligible.length <
      rules.RELIC_COUNT + rules.MUD_COUNT + rules.FLARE_COUNT + rules.STUN_COUNT
  ) {
    throw new Error(`Insufficient event placements for ${dateKey}`);
  }

  const bfsCache = new Map<string, ReadonlyMap<string, number>>();
  const bfsDist = (origin: Coord, target: Coord) => {
    const oKey = coordKey(origin);
    let dists = bfsCache.get(oKey);
    if (!dists) {
      dists = searchPaths(origin, passable).distances;
      bfsCache.set(oKey, dists);
    }
    return dists.get(coordKey(target)) ?? 999;
  };
  const minDistTo = (cell: Coord, group: readonly Coord[]) => {
    if (group.length === 0) return 999;
    let best = 999;
    for (const other of group) {
      const d = bfsDist(other, cell);
      if (d < best) best = d;
    }
    return best;
  };
  const pickSpaced = (
    pool: readonly Coord[],
    spacedFrom: readonly Coord[],
    minBfs: number,
    scoreFn: (cell: Coord, minDist: number) => number,
    hardFilter?: (cell: Coord) => boolean
  ): Coord | undefined => {
    const filtered = hardFilter ? pool.filter(hardFilter) : pool;
    if (filtered.length === 0) return undefined;
    const startFloor = spacedFrom.length > 0 ? minBfs : 0;
    for (let floor = startFloor; floor >= 0; floor--) {
      let best: Coord | undefined;
      let bestScore = -Infinity;
      for (const cell of filtered) {
        const d = minDistTo(cell, spacedFrom);
        if (d < floor) continue;
        const score = scoreFn(cell, d);
        if (score > bestScore) {
          bestScore = score;
          best = cell;
        }
      }
      if (best) return best;
    }
    return undefined;
  };

  // 1. Relics: pacing zones + farthest-point BFS spread + guaranteed off-route quota.
  const placedRelics: Coord[] = [];
  let offPlaced = 0;
  for (let slot = 0; slot < rules.RELIC_COUNT; slot++) {
    const pool = available();
    const rem = rules.RELIC_COUNT - slot;
    const mustOff = rules.MIN_OFF_ROUTE_RELICS - offPlaced >= rem;
    const preferOff = (slot === 2 || slot === 4) && pool.some(isOffRoute);
    const filter = mustOff || preferOff ? isOffRoute : undefined;
    const minBfs = slot === 0 ? 0 : slot === 1 ? 6 : 5;
    const scoreFn = (cell: Coord, minDist: number) => {
      const k = coordKey(cell);
      const dStart = fromStart.get(k)!;
      const dExit = fromExit.get(k)!;
      const deg = degrees.get(k) ?? 2;
      if (slot === 0) {
        return (
          bandBonus(dStart, 4, 10, 24) +
          (isOffRoute(cell) ? 10 : 0) +
          (deg !== 2 ? 6 : 0)
        );
      }
      if (slot === 1) {
        return (
          bandBonus(dStart, 8, 16, 20) +
          Math.min(minDist, 14) * 2.5 +
          (deg >= 3 ? 5 : 0)
        );
      }
      if (slot === 2) {
        const theme = roomThemes?.[k];
        const themeScore =
          theme === 'vault' ? 30 : theme === 'hub' ? 24 : theme ? 16 : 0;
        return themeScore + (deg >= 3 ? 8 : 0) + Math.min(minDist, 12) * 1.5;
      }
      if (slot === 3) {
        return (
          bandBonus(dExit, 2, 14, 18) +
          (dStart >= 10 ? 10 : 0) +
          Math.min(minDist, 12) * 2
        );
      }
      if (slot === 4) {
        return (
          (deg === 1 ? 26 : deg >= 3 ? 6 : 0) +
          Math.min(dStart, 24) * 1.4 +
          Math.min(minDist, 12) * 1.5
        );
      }
      return Math.min(minDist, 14) * 2 + (isOffRoute(cell) ? 6 : 0);
    };
    const picked =
      pickSpaced(pool, placedRelics, minBfs, scoreFn, filter) ??
      (!mustOff ? pickSpaced(pool, placedRelics, minBfs, scoreFn) : undefined);
    if (!picked) {
      throw new Error(`Insufficient relic placements for ${dateKey}`);
    }
    events.set(coordKey(picked), 'relic');
    placedRelics.push(picked);
    if (isOffRoute(picked)) offPlaced++;
  }

  // 2. Flares: early / mid / late pacing bands on navigable routes with BFS spacing.
  const placedFlares: Coord[] = [];
  for (let slot = 0; slot < rules.FLARE_COUNT; slot++) {
    const pool = available();
    const minBfs = slot === 0 ? 0 : 6;
    const picked = pickSpaced(pool, placedFlares, minBfs, (cell, minDist) => {
      const k = coordKey(cell);
      const dStart = fromStart.get(k)!;
      const deg = degrees.get(k) ?? 2;
      const navBonus = deg >= 2 ? 14 : -10;
      const relicPenalty = minDistTo(cell, placedRelics) <= 1 ? -10 : 0;
      const band =
        slot === 0
          ? bandBonus(dStart, 3, 8, 22)
          : slot === 1
            ? bandBonus(dStart, 8, 15, 22) + Math.min(minDist, 12) * 1.5
            : bandBonus(dStart, 12, 24, 22) + Math.min(minDist, 12) * 1.5;
      return band + navBonus + relicPenalty;
    });
    if (!picked) {
      throw new Error(`Insufficient flare placements for ${dateKey}`);
    }
    events.set(coordKey(picked), 'flare');
    placedFlares.push(picked);
  }

  // 3. Stun Flashes: confrontation zone + exit-sprint zone with wide separation.
  const placedStuns: Coord[] = [];
  for (let slot = 0; slot < rules.STUN_COUNT; slot++) {
    const pool = available();
    const spacedFrom = slot === 0 ? placedFlares : placedStuns;
    const minBfs = slot === 0 ? 4 : 7;
    const picked = pickSpaced(pool, spacedFrom, minBfs, (cell, minDist) => {
      const k = coordKey(cell);
      const dStart = fromStart.get(k)!;
      const dExit = fromExit.get(k)!;
      const deg = degrees.get(k) ?? 2;
      const navBonus = deg >= 2 ? 14 : -10;
      const nearRelic = minDistTo(cell, placedRelics) <= 1 ? -8 : 0;
      if (slot === 0) {
        return (
          bandBonus(dStart, 5, 13, 22) +
          navBonus +
          nearRelic +
          Math.min(minDist, 8) * 1.2
        );
      }
      const nearFlare = minDistTo(cell, placedFlares) <= 1 ? -8 : 0;
      return (
        bandBonus(dExit, 2, 11, 22) +
        (dStart >= 10 ? 10 : 0) +
        navBonus +
        nearFlare +
        Math.min(minDist, 14) * 2
      );
    });
    if (!picked) {
      throw new Error(`Insufficient stun placements for ${dateKey}`);
    }
    events.set(coordKey(picked), 'stun');
    placedStuns.push(picked);
  }

  // 4. Mud traps: never on shortest safeRoute, no adjacent narrow corridors, near detours/relics.
  const mudCandidates = safeRoute
    ? available().filter((cell) => !safeRoute.has(coordKey(cell)))
    : available();
  const placedMud: Coord[] = [];
  const mudOk = (cell: Coord) => {
    const narrow = (degrees.get(coordKey(cell)) ?? 2) <= 2;
    if (!narrow) return true;
    return !placedMud.some(
      (other) =>
        manhattan(cell, other) === 1 && (degrees.get(coordKey(other)) ?? 2) <= 2
    );
  };
  for (let slot = 0; slot < rules.MUD_COUNT; slot++) {
    const remainingPool = mudCandidates.filter(
      (cell) => !placedMud.some((other) => sameCoord(cell, other))
    );
    const picked = pickSpaced(
      remainingPool,
      placedMud,
      4,
      (cell, minDist) => {
        const k = coordKey(cell);
        const deg = degrees.get(k) ?? 2;
        const dRelic = minDistTo(cell, placedRelics);
        const theme = roomThemes?.[k];
        return (
          (deg >= 2 ? 14 : -12) +
          (dRelic >= 2 && dRelic <= 5 ? 16 : 0) +
          (theme === 'mire' ? 12 : 0) +
          Math.min(minDist, 10) * 1.8
        );
      },
      mudOk
    );
    if (!picked) break;
    placedMud.push(picked);
  }
  const finalMud =
    placedMud.length === rules.MUD_COUNT
      ? placedMud
      : chooseMud(mudCandidates, rules.MUD_COUNT, degrees);
  for (const cell of finalMud) events.set(coordKey(cell), 'mud');
}

function computeOpeningSigns(
  start: Coord,
  passable: (cell: Coord) => boolean,
  events: ReadonlyMap<string, EventType>
): Readonly<Record<string, SignKind>> | undefined {
  const openings = adjacent(start).filter(passable);
  if (openings.length < 2) return undefined;
  const signs: Record<string, SignKind> = {};
  for (const entry of openings) {
    const blocked = new Set(
      openings.filter((o) => !sameCoord(o, entry)).map(coordKey)
    );
    blocked.add(coordKey(start));
    const { order, distances } = searchPaths(
      entry,
      (cell) => passable(cell) && !blocked.has(coordKey(cell))
    );
    const nearestIn = (maxDepth: number) => {
      let supply = Infinity;
      let mud = Infinity;
      for (const cell of order) {
        const d = distances.get(coordKey(cell)) ?? Infinity;
        if (d > maxDepth) break;
        const ev = events.get(coordKey(cell));
        if ((ev === 'flare' || ev === 'stun') && d < supply) supply = d;
        else if (ev === 'mud' && d < mud) mud = d;
      }
      return { supply, mud };
    };
    const within8 = nearestIn(8);
    const within14 = nearestIn(14);
    const all = nearestIn(Infinity);
    const chosen =
      within8.supply < Infinity || within8.mud < Infinity
        ? within8
        : within14.supply < Infinity || within14.mud < Infinity
          ? within14
          : all;
    signs[coordKey(entry)] = chosen.supply <= chosen.mud ? 'lantern' : 'mud';
  }
  return Object.freeze(signs);
}

function computeCrackedWalls(
  size: number,
  start: Coord,
  passable: (cell: Coord) => boolean,
  fromStart: ReadonlyMap<string, number>,
  events: ReadonlyMap<string, EventType>
): readonly string[] {
  const openings = adjacent(start).filter(passable);
  const b0 =
    openings.length >= 2
      ? searchPaths(
          openings[0]!,
          (c) =>
            passable(c) &&
            !sameCoord(c, start) &&
            !sameCoord(c, openings[1]!)
        ).distances
      : new Map<string, number>();
  const b1 =
    openings.length >= 2
      ? searchPaths(
          openings[1]!,
          (c) =>
            passable(c) &&
            !sameCoord(c, start) &&
            !sameCoord(c, openings[0]!)
        ).distances
      : new Map<string, number>();
  const branchOf = (cell: Coord) => {
    const k = coordKey(cell);
    const d0 = b0.get(k) ?? Infinity;
    const d1 = b1.get(k) ?? Infinity;
    if (d0 === Infinity && d1 === Infinity) return -1;
    return d0 <= d1 ? 0 : 1;
  };
  const supplyKeys = [...events.entries()]
    .filter(([, ev]) => ev === 'flare' || ev === 'stun')
    .map(([k]) => k);

  type WallCand = {
    x: number;
    y: number;
    detour: number;
    minStart: number;
    crossBranch: boolean;
    nearSupply: boolean;
  };
  const allCands: WallCand[] = [];
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (passable({ x, y })) continue;
      const hOpen =
        passable({ x: x - 1, y }) &&
        passable({ x: x + 1, y }) &&
        !passable({ x, y: y - 1 }) &&
        !passable({ x, y: y + 1 });
      const vOpen =
        passable({ x, y: y - 1 }) &&
        passable({ x, y: y + 1 }) &&
        !passable({ x: x - 1, y }) &&
        !passable({ x: x + 1, y });
      if (!hOpen && !vOpen) continue;
      const a = hOpen ? { x: x - 1, y } : { x, y: y - 1 };
      const b = hOpen ? { x: x + 1, y } : { x, y: y + 1 };
      const fromA = searchPaths(a, passable).distances;
      const fromB = searchPaths(b, passable).distances;
      const detour = fromA.get(coordKey(b)) ?? 0;
      const minStart = Math.min(
        fromStart.get(coordKey(a)) ?? Infinity,
        fromStart.get(coordKey(b)) ?? Infinity
      );
      const ba = branchOf(a);
      const bb = branchOf(b);
      const crossBranch = ba !== -1 && bb !== -1 && ba !== bb;
      const nearSupply = supplyKeys.some(
        (k) => (fromA.get(k) ?? Infinity) <= 3 || (fromB.get(k) ?? Infinity) <= 3
      );
      allCands.push({ x, y, detour, minStart, crossBranch, nearSupply });
    }
  }
  const primary = allCands.filter((c) => c.detour >= 6 && c.minStart >= 4);
  const fallback = allCands.filter((c) => c.detour >= 4 && c.minStart >= 3);
  const pool =
    primary.length > 0
      ? primary
      : fallback.length > 0
        ? fallback
        : allCands.filter((c) => c.detour >= 4);
  pool.sort(
    (a, b) =>
      Number(b.minStart <= 10) - Number(a.minStart <= 10) ||
      Number(b.crossBranch && b.nearSupply) -
        Number(a.crossBranch && a.nearSupply) ||
      Number(b.crossBranch) - Number(a.crossBranch) ||
      b.detour - a.detour ||
      a.minStart - b.minStart ||
      a.y - b.y ||
      a.x - b.x
  );
  const picked: WallCand[] = [];
  for (const cand of pool) {
    if (picked.every((other) => manhattan(cand, other) >= 5)) {
      picked.push(cand);
      if (picked.length === 3) break;
    }
  }
  return Object.freeze(picked.map((c) => `${c.x},${c.y}`));
}

export function generateMaze(
  dateKey: string,
  rules: Rules = rulesForDate(dateKey)
): DailyMaze {
  const random = mulberry32(seedForDate(dateKey));
  const size = rules.MAZE_SIZE;
  const start = Object.freeze({ x: 1, y: 1 });
  const layout = selectLayoutStrategy(rules)(dateKey, start, rules, random);
  const { paths } = layout;
  const passable = (cell: Coord) => paths.has(coordKey(cell));
  const cells = scanInterior(size).filter(passable);
  const fromStart = (layout.fromStart ?? searchPaths(start, passable))
    .distances;
  const exitChoices = cells.filter((cell) => {
    const distance = fromStart.get(coordKey(cell))!;
    return distance >= rules.EXIT_MIN_DIST && distance <= rules.EXIT_MAX_DIST;
  });
  const exit =
    layout.exit ?? exitChoices[Math.floor(random() * exitChoices.length)];
  if (!exit)
    throw new Error(`No exit at the configured distance for ${dateKey}`);
  const optimalSteps = fromStart.get(coordKey(exit))!;
  const fromExit = searchPaths(exit, passable).distances;
  const events = new Map<string, EventType>([[coordKey(exit), 'exit']]);
  const eligible = cells.filter(
    (cell) => !sameCoord(cell, exit) && fromStart.get(coordKey(cell))! > 2
  );
  const degrees = new Map(
    eligible.map((cell) => [
      coordKey(cell),
      adjacent(cell).filter(passable).length,
    ])
  );
  const available = () =>
    shuffled(
      eligible.filter((cell) => !events.has(coordKey(cell))),
      random
    );
  const safeRoute = layout.exit
    ? new Set(routeTo(exit, layout.fromStart!.previous).map(coordKey))
    : null;
  if (rules.SMART_LOOT_PLACEMENT) {
    placeSmartEvents({
      dateKey,
      rules,
      eligible,
      passable,
      fromStart,
      fromExit,
      optimalSteps,
      degrees,
      safeRoute,
      roomThemes: layout.roomThemes,
      events,
      available,
    });
  } else {
    const mark = (selected: readonly Coord[], event: EventType) => {
      for (const cell of selected) events.set(coordKey(cell), event);
    };
    const relicPool = available();
    const offRoute = relicPool.filter((cell) => {
      const key = coordKey(cell);
      return fromStart.get(key)! + fromExit.get(key)! > optimalSteps;
    });
    if (rules.APEX_EDITION) {
      const tierOrder = (cell: Coord) => {
        const deg = degrees.get(coordKey(cell)) ?? 2;
        return deg === 1 ? 0 : deg >= 3 ? 1 : 2;
      };
      offRoute.sort((a, b) => tierOrder(a) - tierOrder(b));
    } else {
      offRoute.sort(
        (a, b) =>
          Number(degrees.get(coordKey(a)) === 2) -
          Number(degrees.get(coordKey(b)) === 2)
      );
    }
    if (
      offRoute.length < rules.MIN_OFF_ROUTE_RELICS ||
      eligible.length <
        rules.RELIC_COUNT + rules.MUD_COUNT + rules.FLARE_COUNT + rules.STUN_COUNT
    ) {
      throw new Error(`Insufficient event placements for ${dateKey}`);
    }
    mark(offRoute.slice(0, rules.MIN_OFF_ROUTE_RELICS), 'relic');
    mark(
      relicPool
        .filter((cell) => !events.has(coordKey(cell)))
        .slice(0, rules.RELIC_COUNT - rules.MIN_OFF_ROUTE_RELICS),
      'relic'
    );
    const mudPool = available();
    mark(
      chooseMud(
        safeRoute
          ? mudPool.filter((cell) => !safeRoute.has(coordKey(cell)))
          : mudPool,
        rules.MUD_COUNT,
        degrees
      ),
      'mud'
    );
    const supplyPool = (list: Coord[]) =>
      rules.APEX_EDITION
        ? list.sort(
            (a, b) =>
              Number(degrees.get(coordKey(b)) === 1) -
              Number(degrees.get(coordKey(a)) === 1)
          )
        : list;
    mark(supplyPool(available()).slice(0, rules.FLARE_COUNT), 'flare');
    mark(supplyPool(available()).slice(0, rules.STUN_COUNT), 'stun');
  }

  let relicTiers: Readonly<Record<string, RelicTier>> | undefined;
  if (rules.APEX_EDITION && !rules.TACTICAL_REDESIGN) {
    const placedRelics = cells.filter(
      (cell) => events.get(coordKey(cell)) === 'relic'
    );
    const isOff = (cell: Coord) => {
      const k = coordKey(cell);
      return fromStart.get(k)! + fromExit.get(k)! > optimalSteps;
    };
    const cursed =
      placedRelics
        .filter((cell) => isOff(cell) && degrees.get(coordKey(cell)) === 1)
        .sort(
          (a, b) =>
            (fromStart.get(coordKey(b)) ?? 0) -
            (fromStart.get(coordKey(a)) ?? 0)
        )[0] ??
      [...placedRelics].sort(
        (a, b) =>
          (fromStart.get(coordKey(b)) ?? 0) - (fromStart.get(coordKey(a)) ?? 0)
      )[0];
    const remaining = placedRelics.filter(
      (cell) => !cursed || !sameCoord(cell, cursed)
    );
    const themes = layout.roomThemes;
    const boon =
      remaining.find((cell) => isOff(cell) && themes?.[coordKey(cell)]) ??
      remaining.find((cell) => isOff(cell)) ??
      remaining[0];
    const tiers: Record<string, RelicTier> = {};
    for (const cell of placedRelics) {
      const key = coordKey(cell);
      tiers[key] =
        cursed && sameCoord(cell, cursed)
          ? 'cursed'
          : boon && sameCoord(cell, boon)
            ? 'boon'
            : 'gold';
    }
    relicTiers = Object.freeze(tiers);
  }

  const signs = rules.TACTICAL_REDESIGN
    ? computeOpeningSigns(start, passable, events)
    : undefined;
  const crackedWalls = rules.TACTICAL_REDESIGN
    ? computeCrackedWalls(size, start, passable, fromStart, events)
    : undefined;

  const grid = Array.from({ length: size }, (_, y) =>
    Object.freeze(
      Array.from({ length: size }, (_, x): MazeCell => {
        const cell = { x, y };
        return Object.freeze({
          ...cell,
          kind: passable(cell) ? 'path' : 'wall',
          event: events.get(coordKey(cell)) ?? 'none',
        });
      })
    )
  );
  return Object.freeze({
    dateKey,
    size,
    grid: Object.freeze(grid),
    start,
    exit: Object.freeze(exit),
    optimalSteps,
    totalRelics: rules.RELIC_COUNT,
    ...(relicTiers ? { relicTiers } : {}),
    ...(layout.roomThemes ? { roomThemes: layout.roomThemes } : {}),
    ...(signs ? { signs } : {}),
    ...(crackedWalls ? { crackedWalls } : {}),
  });
}
