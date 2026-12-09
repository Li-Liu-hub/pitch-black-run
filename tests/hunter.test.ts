import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rulesForDate } from '../src/shared/constants.ts';
import { advanceRun, createRun, moveRun } from '../src/shared/engine.ts';
import { hunterCanSee, hunterStep, startHunt } from '../src/shared/hunter.ts';
import { generateMaze } from '../src/shared/maze.ts';
import type { Direction } from '../src/shared/types.ts';
import { corridor, point } from './fixtures/engine.ts';

const key = '2026-11-30';

test('hunter sight is range-limited and a diagonal ray will not cut a closed corner', () => {
  const draft = corridor();
  const maze = {
    ...draft,
    grid: [
      [
        { x: 0, y: 0, kind: 'wall', event: 'none' },
        { x: 1, y: 0, kind: 'path', event: 'none' },
      ],
      draft.grid[1]!,
    ],
  } satisfies typeof draft;
  assert.equal(hunterCanSee(maze, point(1), point(4), 3), true);
  assert.equal(hunterCanSee(maze, point(1), point(4), 2), false);
  assert.equal(hunterCanSee(maze, point(2), { x: 1, y: 0 }, 3), false);
});

test('the hunter telegraphs a detour before moving and sticks to its announced target', () => {
  const run = createRun(generateMaze(key));
  const moves: Direction[] = [
    'east',
    'west',
    'south',
    'south',
    'south',
    'south',
  ];
  for (const [i, direction] of moves.entries())
    assert.ok(moveRun(run, direction, i * 450));
  assert.equal(run.hunt?.mode, 'cutoff');
  assert.deepEqual(run.monster, run.maze.start);
  const target = run.hunt?.target;
  assert.ok(target);
  advanceRun(run, 2650);
  assert.equal(run.hunt?.mode, 'cutoff');
  assert.deepEqual(run.hunt?.target, target);
  assert.notDeepEqual(run.monster, run.maze.start);
});

test('lost contact follows the last heard position and the usual recovery beat is skipped when enraged', () => {
  const run = createRun(corridor(), rulesForDate(key));
  const hunt = startHunt();
  const monster = point(2);
  run.player = point(11);
  hunt.lastKnown = point(4);
  assert.deepEqual(hunterStep(run, monster, hunt), point(3));
  assert.equal(hunt.mode, 'search');
  assert.deepEqual(hunt.target, point(4));

  run.player = point(6);
  hunt.pressure = run.rules.HUNTER_PRESSURE_BEATS;
  assert.deepEqual(hunterStep(run, monster, hunt), monster);
  assert.equal(hunt.mode, 'recover');
  hunt.pressure = run.rules.HUNTER_PRESSURE_BEATS;
  run.enrageUntil = 4000;
  assert.deepEqual(hunterStep(run, monster, hunt), point(3));
  assert.equal(hunt.mode, 'pursuit');
});

test('advancing in one jump or frame-sized samples preserves tactical state and result', () => {
  const maze = generateMaze(key);
  const quick = createRun(maze);
  const granular = createRun(maze);
  const moves: Direction[] = [
    'east',
    'west',
    'south',
    'south',
    'south',
    'south',
  ];
  for (const [i, direction] of moves.entries()) {
    assert.ok(moveRun(quick, direction, i * 450));
    assert.ok(moveRun(granular, direction, i * 450));
  }
  advanceRun(quick, 12000);
  for (let now = 2251; now <= 12000; now += 13) advanceRun(granular, now);
  advanceRun(granular, 12000);
  assert.deepEqual(granular, quick);
});
