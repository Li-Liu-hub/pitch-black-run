import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dateKeyAt,
  DAY_MS,
  DEFAULT_RULES,
  defineRules,
  rulesForDate,
  type Rules,
} from '../src/shared/constants.ts';
import {
  adjacent,
  braidCandidates,
  carveTree,
  computeShadowcast,
  coordKey,
  entranceRoutes,
  generateMaze,
  isPath,
  meaningfulFork,
  routeTo,
  searchPaths,
} from '../src/shared/maze.ts';
import {
  fnv1a,
  mulberry32,
  seedForDate,
  shuffled,
} from '../src/shared/prng.ts';
import type { DailyMaze } from '../src/shared/types.ts';

function distances(maze: DailyMaze, x: number, y: number) {
  const distance = new Map([[coordKey({ x, y }), 0]]);
  const queue = [[x, y]];
  for (const [column, row] of queue) {
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const next = coordKey({ x: column + dx, y: row + dy });
      if (
        maze.grid[row + dy]?.[column + dx]?.kind !== 'path' ||
        distance.has(next)
      )
        continue;
      distance.set(next, distance.get(coordKey({ x: column, y: row }))! + 1);
      queue.push([column + dx, row + dy]);
    }
  }
  return distance;
}

function verify(dateKey: string, rules: Rules = rulesForDate(dateKey)) {
  const maze = generateMaze(dateKey, rules);
  assert.deepEqual(maze, generateMaze(dateKey, rules), dateKey);
  const passable = ({ x, y }) => maze.grid[y]?.[x]?.kind === 'path';
  const fromStart = distances(maze, 1, 1);
  const fromExit = distances(maze, maze.exit.x, maze.exit.y);
  const paths = maze.grid.flat().filter(passable);
  assert.equal(paths.length, fromStart.size, dateKey);
  assert.equal(maze.optimalSteps, fromStart.get(coordKey(maze.exit)), dateKey);
  assert.ok(
    maze.optimalSteps >= rules.EXIT_MIN_DIST &&
      maze.optimalSteps <= rules.EXIT_MAX_DIST,
    dateKey
  );
  const edges =
    paths.reduce(
      (count, cell) => count + adjacent(cell).filter(passable).length,
      0
    ) / 2;
  assert.ok(edges > paths.length - 1, dateKey);
  for (const cell of maze.grid.flat()) {
    const label = `${dateKey} ${coordKey(cell)}`;
    if (
      [0, maze.size - 1].includes(cell.x) ||
      [0, maze.size - 1].includes(cell.y)
    )
      assert.equal(cell.kind, 'wall', label);
    if (cell.event === 'none') continue;
    assert.ok(fromStart.get(coordKey(cell))! > 2, label);
    if (cell.event !== 'mud' || adjacent(cell).filter(passable).length > 2)
      continue;
    for (const other of adjacent(cell)) {
      if (maze.grid[other.y]?.[other.x]?.event === 'mud')
        assert.ok(adjacent(other).filter(passable).length > 2, label);
    }
  }
  for (const [event, count] of Object.entries({
    exit: 1,
    relic: rules.RELIC_COUNT,
    mud: rules.MUD_COUNT,
    flare: rules.FLARE_COUNT,
    stun: rules.STUN_COUNT,
  })) {
    assert.equal(
      paths.filter((cell) => cell.event === event).length,
      count,
      `${dateKey} ${event}`
    );
  }
  assert.ok(
    paths.filter(
      (cell) =>
        cell.event === 'relic' &&
        fromStart.get(coordKey(cell))! + fromExit.get(coordKey(cell))! >
          maze.optimalSteps
    ).length >= rules.MIN_OFF_ROUTE_RELICS,
    dateKey
  );
}

test('the tree is connected and only the initial shuffled braid candidates are opened', () => {
  const dateKey = '2026-12-01';
  const random = mulberry32(seedForDate(dateKey));
  const base = carveTree(15, { x: 1, y: 1 }, random);
  const passable = (cell) => base.has(coordKey(cell));
  const tree = searchPaths({ x: 1, y: 1 }, passable);
  assert.equal(tree.order.length, base.size);
  assert.equal(
    tree.order.flatMap(adjacent).filter(passable).length / 2,
    base.size - 1
  );
  const candidates = shuffled(braidCandidates(15, passable), random);
  const opened = generateMaze(dateKey, DEFAULT_RULES)
    .grid.flat()
    .filter((cell) => cell.kind === 'path' && !passable(cell));
  assert.deepEqual(
    new Set(opened.map(coordKey)),
    new Set(
      candidates.slice(0, Math.floor(candidates.length * 0.18)).map(coordKey)
    )
  );
});

test('all 365 UTC dates in 2026 satisfy daily maze rules', () => {
  const start = Date.parse('2026-01-01');
  for (let day = 0; day < 365; day++) verify(dateKeyAt(start + day * DAY_MS));
});

test('the new edition preserves daily invariants and gives earlier choices across 365 seeds', () => {
  const start = Date.parse('2026-01-01');
  const grown = rulesForDate('2026-11-29');
  const lateFork = (maze: DailyMaze) => {
    const passable = ({ x, y }: { x: number; y: number }) =>
      maze.grid[y]?.[x]?.kind === 'path';
    const { previous } = searchPaths(maze.start, passable, maze.exit);
    const route = [maze.exit];
    for (
      let cell = previous.get(coordKey(maze.exit));
      cell;
      cell = previous.get(coordKey(cell))
    )
      route.push(cell);
    return route
      .reverse()
      .slice(0, 4)
      .every(
        (cell, step) =>
          adjacent(cell).filter(passable).length < (step === 0 ? 2 : 3)
      );
  };
  let legacyLate = 0;
  let grownLate = 0;
  for (let day = 0; day < 365; day++) {
    const key = dateKeyAt(start + day * DAY_MS);
    verify(key, grown);
    legacyLate += Number(lateFork(generateMaze(key, DEFAULT_RULES)));
    grownLate += Number(lateFork(generateMaze(key, grown)));
  }
  assert.ok(
    grownLate < legacyLate / 3,
    `${grownLate} new dates vs ${legacyLate} old dates without a choice before the hunt`
  );
});

test('alternate sizing works and impossible exit parameters identify the failure', () => {
  verify(
    '2026-12-01',
    defineRules({ MAZE_SIZE: 17, EXIT_MIN_DIST: 20, EXIT_MAX_DIST: 25 })
  );
  assert.throws(
    () =>
      generateMaze(
        '2026-12-01',
        defineRules({ EXIT_MIN_DIST: 500, EXIT_MAX_DIST: 500 })
      ),
    /No exit.*2026-12-01/
  );
});

test('365 room maps have two viable opening routes and a mud-free shortest route', () => {
  const first = Date.parse('2026-11-30');
  for (let day = 0; day < 365; day++) {
    const key = dateKeyAt(first + day * DAY_MS);
    const maze = generateMaze(key);
    const passable = (cell) => isPath(maze, cell);
    const routes = entranceRoutes(maze.start, passable);
    assert.ok(routes && meaningfulFork(maze.exit, routes), key);
    const roomCenters = maze.grid
      .flat()
      .filter(
        ({ x, y }) =>
          x % 2 === 0 &&
          y % 2 === 0 &&
          [-1, 0, 1].every((dy) =>
            [-1, 0, 1].every((dx) => passable({ x: x + dx, y: y + dy }))
          )
      );
    assert.ok(roomCenters.length >= rulesForDate(key).MAZE_ROOMS, key);
    const { previous } = searchPaths(maze.start, passable, maze.exit);
    assert.equal(
      routeTo(maze.exit, previous).some(
        ({ x, y }) => maze.grid[y]![x]!.event === 'mud'
      ),
      false,
      key
    );
  }
});

test('representative daily maze digests stay stable', () => {
  const fixtures = new Map([
    ['2026-01-01', 'ef409bed'],
    ['2026-11-27', 'aef7cf32'],
    ['2026-11-28', '9ef94900'],
    ['2026-11-29', '82ee1504'],
    ['2026-11-30', '1ed66cb7'],
    ['2026-12-01', 'df38b6b9'],
    ['2026-12-03', 'd877923b'],
    ['2026-12-08', '8268fbbf'],
    ['2026-12-31', '5ff375c0'],
  ]);
  for (const [dateKey, digest] of fixtures) {
    assert.equal(
      fnv1a(JSON.stringify(generateMaze(dateKey))).toString(16),
      digest,
      dateKey
    );
  }
});

test('2026-12-03 Apex mazes populate 3-tier chests, room themes, and shadowcasting', () => {
  const first = Date.parse('2026-12-03');
  const apexRules = rulesForDate('2026-12-03');
  for (let day = 0; day < 60; day++) {
    const key = dateKeyAt(first + day * DAY_MS);
    const maze = generateMaze(key, apexRules);
    assert.ok(maze.relicTiers, key);
    const tiers = Object.entries(maze.relicTiers);
    assert.equal(tiers.length, maze.totalRelics, key);
    assert.equal(
      tiers.filter(([, t]) => t === 'gold').length,
      3,
      key
    );
    assert.equal(
      tiers.filter(([, t]) => t === 'boon').length,
      1,
      key
    );
    assert.equal(
      tiers.filter(([, t]) => t === 'cursed').length,
      1,
      key
    );
    for (const [coord] of tiers) {
      const [x, y] = coord.split(',').map(Number);
      assert.equal(maze.grid[y!]![x!]!.event, 'relic', key);
    }
    assert.ok(maze.roomThemes, key);
    const themes = new Set(Object.values(maze.roomThemes));
    assert.deepEqual(themes, new Set(['vault', 'mire', 'hub']), key);
  }

  const sample = generateMaze('2026-12-03');
  const blocked = Array.from({ length: 7 }, (_, y) =>
    Array.from({ length: 7 }, (_, x): import('../src/shared/types.ts').MazeCell => ({
      x,
      y,
      kind:
        x === 0 || y === 0 || x === 6 || y === 6 || (x === 3 && y >= 1 && y <= 4)
          ? 'wall'
          : 'path',
      event: 'none',
    }))
  );
  const walledMaze: DailyMaze = { ...sample, size: 7, grid: blocked };
  const behindWall = blocked[2]![4]!;
  assert.equal(
    computeShadowcast(walledMaze, { x: 2, y: 2 }, 3).has(behindWall),
    false
  );
  assert.equal(
    computeShadowcast(walledMaze, { x: 2, y: 2 }, 3, new Set(['3,2'])).has(
      behindWall
    ),
    true
  );
});
