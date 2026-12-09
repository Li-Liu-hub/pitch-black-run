import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineRules } from '../src/shared/constants.ts';
import {
  advanceRun,
  createRun,
  isLitByFlare,
  moveRun,
} from '../src/shared/engine.ts';
import { corridor, point } from './fixtures/engine.ts';

test('only a successful first movement starts the clock; cooldown is inclusive', () => {
  const run = createRun(corridor());
  assert.equal(moveRun(run, 'north', 10_000), false);
  assert.equal(run.status, 'idle');
  assert.equal(moveRun(run, 'east', 11_000), true);
  assert.equal(moveRun(run, 'west', 109), false);
  assert.equal(moveRun(run, 'east', 110), true);
  assert.deepEqual(run.moves, [
    { direction: 'east', timeMs: 0 },
    { direction: 'east', timeMs: 110 },
  ]);
});

test('fourth movement spawns safely and the first beat occurs at 1230ms', () => {
  const run = createRun(corridor());
  for (const time of [0, 110, 220]) assert.ok(moveRun(run, 'east', time));
  assert.equal(run.monster, null);
  assert.ok(moveRun(run, 'east', 330));
  assert.deepEqual(run.monster, point(1));
  advanceRun(run, 1229);
  assert.deepEqual(run.monster, point(1));
  advanceRun(run, 1230);
  assert.deepEqual(run.monster, point(2));

  const folded = createRun(corridor());
  moveRun(folded, 'east', 0);
  moveRun(folded, 'east', 110);
  moveRun(folded, 'west', 220);
  moveRun(folded, 'west', 330);
  assert.deepEqual(folded.player, point(1));
  assert.deepEqual(folded.monster, point(4));
  assert.equal(folded.status, 'playing');
});

test('time jumps equal incremental advances, with capture taking priority at the same instant', () => {
  const maze = corridor();
  const a = createRun(maze);
  const b = createRun(maze);
  for (const time of [0, 110, 220, 330]) {
    moveRun(a, 'east', time);
    moveRun(b, 'east', time);
  }
  advanceRun(a, 2130);
  advanceRun(b, 1230);
  // A suspended caller sends the same effective milliseconds after resuming.
  advanceRun(b, 2130);
  assert.deepEqual(a, b);
  assert.equal(moveRun(a, 'east', 3930), false);
  assert.equal(a.status, 'caught');
  assert.equal(a.timeMs, 3930);
  advanceRun(a, 8000);
  assert.equal(a.timeMs, 3930);
});

test('moving into the monster on an exit is caught; a free exit ends immediately', () => {
  const maze = corridor({ 6: 'exit' });
  const a = createRun(maze);
  const b = createRun(maze);
  for (const time of [0, 110, 220, 330]) {
    moveRun(a, 'east', time);
    moveRun(b, 'east', time);
  }
  a.monster = point(6);
  assert.equal(moveRun(a, 'east', 440), true);
  assert.equal(a.status, 'caught');
  assert.equal(moveRun(b, 'east', 440), true);
  assert.equal(b.status, 'escaped');
  assert.deepEqual(maze.grid[1]?.[6], {
    x: 6,
    y: 1,
    kind: 'path',
    event: 'exit',
  });
  assert.equal(moveRun(b, 'west', 550), false);
  assert.equal(b.timeMs, 440);
});

test('relics preserve partial beat progress and are consumed independently per run', () => {
  const maze = corridor({ 6: 'relic', 7: 'relic', 12: 'exit' });
  const run = createRun(maze);
  for (const time of [0, 110, 220, 330, 780]) moveRun(run, 'east', time);
  assert.equal(run.enrageUntil, 4780);
  advanceRun(run, 1104);
  assert.deepEqual(run.monster, point(1));
  advanceRun(run, 1105);
  assert.deepEqual(run.monster, point(2));
  moveRun(run, 'east', 1105);
  assert.equal(run.enrageUntil, 5105);
  moveRun(run, 'west', 1215);
  assert.equal(run.relics, 2);
  assert.deepEqual(run.timeline, [
    'step',
    'step',
    'step',
    'step',
    'relic',
    'relic',
    'step',
  ]);
  const replay = createRun(maze);
  for (const time of [0, 110, 220, 330, 780]) moveRun(replay, 'east', time);
  assert.equal(replay.relics, 1);
});

test('stun preserves beat progress through enrage expiry, and flare follows the player', () => {
  const run = createRun(
    corridor({ 3: 'relic', 4: 'flare', 6: 'stun', 12: 'exit' }),
    defineRules({ MONSTER_ENRAGE_DURATION_MS: 500 })
  );
  for (const time of [0, 110, 220, 330, 440]) moveRun(run, 'east', time);
  assert.equal(isLitByFlare(run, point(9)), true);
  assert.equal(isLitByFlare(run, point(10)), false);
  advanceRun(run, 2940);
  assert.deepEqual(run.monster, point(1));
  assert.equal(run.enrageUntil, 610);
  assert.equal(isLitByFlare(run, point(9)), true);
  advanceRun(run, 3220);
  assert.equal(isLitByFlare(run, point(9)), false);
  advanceRun(run, 3687);
  assert.deepEqual(run.monster, point(1));
  advanceRun(run, 3688);
  assert.deepEqual(run.monster, point(2));
});

test('mud before and on spawn only locks; after spawn it can capture immediately', () => {
  const before = createRun(corridor({ 3: 'mud' }));
  moveRun(before, 'east', 0);
  moveRun(before, 'east', 110);
  assert.equal(before.monster, null);
  assert.equal(moveRun(before, 'east', 909), false);
  assert.equal(moveRun(before, 'east', 910), true);
  const fourth = createRun(corridor({ 5: 'mud' }));
  for (const time of [0, 110, 220, 330]) moveRun(fourth, 'east', time);
  assert.deepEqual(fourth.monster, point(1));
  assert.equal(fourth.lockUntil, 1130);
  const folded = createRun(corridor({ 3: 'mud' }));
  const directions: import('../src/shared/types.ts').Direction[] = [
    'east',
    'west',
    'east',
    'west',
    'east',
    'east',
  ];
  for (const [index, direction] of directions.entries()) {
    moveRun(folded, direction, index * 110);
  }
  assert.equal(folded.status, 'caught');
  assert.deepEqual(folded.timeline.slice(-2), ['mud', 'caught']);
});

test('alternate movement, chase and mud parameters control the same boundaries', () => {
  const run = createRun(
    corridor({ 5: 'mud' }),
    defineRules({
      MOVE_COOLDOWN_MS: 150,
      MONSTER_BASE_TICK_MS: 1200,
      MUD_LOCK_MS: 500,
    })
  );
  for (const time of [0, 150, 300, 450]) assert.ok(moveRun(run, 'east', time));
  assert.equal(moveRun(run, 'east', 949), false);
  assert.equal(moveRun(run, 'east', 950), true);
  advanceRun(run, 1649);
  assert.deepEqual(run.monster, point(1));
  advanceRun(run, 1650);
  assert.deepEqual(run.monster, point(2));
});
