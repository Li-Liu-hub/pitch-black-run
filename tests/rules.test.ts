import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dateKeyAt,
  DEFAULT_RULES,
  defineRules,
  isDateKey,
  rulesForDate,
} from '../src/shared/constants.ts';
import {
  fnv1a,
  mulberry32,
  seedForDate,
  shuffled,
} from '../src/shared/prng.ts';
import type { MazeCell } from '../src/shared/types.ts';

test('shared coordinates index rows before columns', () => {
  const cell: MazeCell = { x: 2, y: 1, kind: 'path', event: 'mud' };
  const grid = [[], [undefined, undefined, cell]];
  assert.equal(grid[cell.y]?.[cell.x], cell);
});

test('UTC midnight alone changes the date and selects a new balance edition', () => {
  assert.equal(
    dateKeyAt('2026-12-02T07:59:59.999+08:00'),
    dateKeyAt('2026-12-01T23:59:59.999Z')
  );
  const rules = defineRules({
    MAZE_SIZE: 17,
    MOVE_COOLDOWN_MS: 150,
    MONSTER_BASE_TICK_MS: 1200,
    MUD_LOCK_MS: 500,
  });
  const editions = [{ effectiveDate: '2026-12-02', rules }];
  assert.equal(
    rulesForDate(dateKeyAt('2026-12-01T23:59:59.999Z'), editions),
    DEFAULT_RULES
  );
  assert.equal(
    rulesForDate(dateKeyAt('2026-12-02T00:00:00.000Z'), editions),
    rules
  );
  assert.deepEqual(
    [
      rules.MAZE_SIZE,
      rules.MOVE_COOLDOWN_MS,
      rules.MONSTER_BASE_TICK_MS,
      rules.MUD_LOCK_MS,
    ],
    [17, 150, 1200, 500]
  );
  assert.deepEqual(
    [
      DEFAULT_RULES.MAZE_SIZE,
      DEFAULT_RULES.MOVE_COOLDOWN_MS,
      DEFAULT_RULES.MONSTER_BASE_TICK_MS,
      DEFAULT_RULES.MUD_LOCK_MS,
    ],
    [15, 110, 900, 800]
  );
  assert.equal(isDateKey('2026-02-29'), false);
  assert.equal(isDateKey('2028-02-29'), true);
  for (const config of [
    { MAZE_SIZE: 14 },
    { RELIC_COUNT: 500 },
    { MIN_OFF_ROUTE_RELICS: 6 },
  ]) {
    assert.throws(() => defineRules(config), RangeError);
  }
});

test('UTF-8 FNV-1a and seeded shuffling are reproducible', () => {
  assert.equal(fnv1a('hello'), 0x4f9f2cab);
  assert.equal(fnv1a('é'), 0x1e9de8c1);
  assert.equal(seedForDate('2026-12-01'), 0x968712b1);
  const first = mulberry32(seedForDate('2026-12-01'));
  const second = mulberry32(seedForDate('2026-12-01'));
  for (let index = 0; index < 20; index++) assert.equal(first(), second());
  const directions = ['north', 'east', 'south', 'west'];
  assert.deepEqual(shuffled(directions, first), shuffled(directions, second));
  assert.deepEqual(directions, ['north', 'east', 'south', 'west']);
});
