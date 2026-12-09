import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  darkRelicGlints,
  eventVisibility,
  exploredTiles,
  hunterDarkSense,
  litTiles,
  threat,
} from '../src/client/renderer/model.ts';
import { rulesForDate } from '../src/shared/constants.ts';
import { createRun } from '../src/shared/engine.ts';
import type { DailyMaze, MazeCell } from '../src/shared/types.ts';
import { corridor, point } from './fixtures/engine.ts';

test('distant clues are hidden unless a live flare reaches the remaining event', () => {
  const run = createRun(corridor({ 5: 'relic' }));
  const relic = run.maze.grid[1]![5]!;
  run.player = point(3);
  assert.equal(eventVisibility(run, relic), 'none');
  run.player = point(4);
  assert.equal(eventVisibility(run, relic), 'hint');
  run.flareUntil = 3000;
  run.player = point(2);
  run.timeMs = 2999;
  assert.equal(eventVisibility(run, relic), 'full');
  run.player = point(1);
  assert.equal(eventVisibility(run, relic), 'none');
  run.player = point(3);
  run.timeMs = 3000;
  assert.equal(eventVisibility(run, relic), 'none');
  run.consumed.add('5,1');
  run.timeMs = 2999;
  assert.equal(eventVisibility(run, relic), 'none');
});

test('darkness hides distant and visited tiles, and flares stop at walls and closed corners', () => {
  const maze = corridor();
  const grid: MazeCell[][] = [
    '#######',
    '#..#..#',
    '##....#',
    '#######',
  ].map((row, y) =>
    Array.from(row, (tile, x) => ({
      x,
      y,
      kind: tile === '.' ? 'path' : 'wall',
      event: x === 4 && y === 1 ? 'relic' : 'none',
    }))
  );
  const run = createRun({ ...maze, grid, start: point(2) });
  const relic = grid[1]![4]!;
  const corner = grid[2]![3]!;
  const south = grid[2]![2]!;
  const wall = grid[1]![3]!;
  run.visited.add('4,1');
  assert.equal(litTiles(run).size, 5);
  assert.equal(litTiles(run).has(south), true);
  assert.equal(litTiles(run).has(relic), false);
  assert.equal(litTiles(run).has(corner), false);

  run.flareUntil = 3000;
  assert.equal(litTiles(run).has(wall), true);
  assert.equal(litTiles(run).has(relic), false);
  assert.equal(litTiles(run).has(corner), false);
  assert.equal(eventVisibility(run, relic), 'none');

  run.player = south;
  assert.equal(litTiles(run).has(grid[2]![5]!), true);
  run.timeMs = run.flareUntil;
  assert.equal(litTiles(run).has(grid[2]![5]!), false);
  assert.equal(litTiles(run).has(corner), true);
});

test('warning cadence is based on path distance and does not cross a wall', () => {
  const run = createRun(corridor());
  run.status = 'playing';
  run.monster = { x: 3, y: 1 };
  const intervals = [4, 5, 6, 7].map((x) => {
    run.player = { x, y: 1 };
    return threat(run)?.period ?? null;
  });
  assert.deepEqual(intervals, [380, 600, 900, null]);
  run.player = { x: 3, y: 2 };
  assert.equal(threat(run), null);
});


test('2026-12-02 torchlight uses LOS, remembers explored fog, and senses nearby relics and hunter', () => {
  const maze = {
    ...corridor({ 4: 'relic', 7: 'relic' }),
    dateKey: '2026-12-02',
  };
  const rules = rulesForDate('2026-12-02');
  const run = createRun(maze, rules, 'knight');
  run.status = 'playing';
  run.player = point(2);
  const nearRelic = maze.grid[1]![4]!;
  const farRelic = maze.grid[1]![7]!;

  // 3-tile torchlight reveals tile 4 directly, while tile 7 glints in the dark (distance 5).
  assert.equal(litTiles(run).has(nearRelic), true);
  assert.equal(eventVisibility(run, nearRelic), 'full');
  assert.equal(litTiles(run).has(farRelic), false);
  assert.deepEqual(darkRelicGlints(run), [{ cell: farRelic, tier: 'gold' }]);

  // Moving away preserves previously illuminated tiles in explored memory.
  const firstExplored = exploredTiles(run).size;
  run.player = point(6);
  run.visited.add('6,1');
  assert.ok(exploredTiles(run).size > firstExplored);
  assert.equal(exploredTiles(run).has(maze.grid[1]![1]!), true);

  // Hunter lurking 4 steps away in the dark triggers directional threat and dark sense.
  run.monster = point(2);
  const warn = threat(run);
  assert.ok(warn);
  assert.equal(warn.steps, 4);
  const sensed = hunterDarkSense(run);
  assert.ok(sensed);
  assert.equal(sensed.steps, 4);
});


test('2026-12-03 Apex shadowcasting respects breached walls and glints show chest tiers', () => {
  const maze: DailyMaze = {
    ...corridor({ 6: 'relic', 7: 'relic' }),
    dateKey: '2026-12-03',
    relicTiers: { '6,1': 'boon', '7,1': 'cursed' },
  };
  const run = createRun(maze, rulesForDate('2026-12-03'), 'knight');
  run.status = 'playing';
  run.player = point(2);
  const glints = darkRelicGlints(run);
  assert.deepEqual(
    glints.map((g) => g.tier),
    ['boon', 'cursed']
  );

  // Wall breach exposes tiles beyond a previously opaque wall.
  const wallGrid = Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 6 }, (_, x): MazeCell => ({
      x,
      y,
      kind:
        y === 2 && (x === 1 || x === 3 || x === 4) ? 'path' : 'wall',
      event: 'none',
    }))
  );
  const walled = createRun(
    { ...maze, size: 6, grid: wallGrid },
    rulesForDate('2026-12-03'),
    'delver'
  );
  walled.player = { x: 1, y: 2 };
  const beyond = wallGrid[2]![4]!;
  assert.equal(litTiles(walled).has(beyond), false);
  walled.kit!.breachedWalls.add('2,2');
  assert.equal(litTiles(walled).has(beyond), true);
});
