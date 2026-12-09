import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ActiveClock,
  canRestoreDate,
  restoreRun,
  type SessionSnapshot,
} from '../src/client/session.ts';
import { escapeRate } from '../src/client/game-api.ts';
import { GRACE_MS } from '../src/shared/constants.ts';
import { createRun, moveRun, advanceRun } from '../src/shared/engine.ts';
import { generateMaze } from '../src/shared/maze.ts';

test('the active clock advances only during visible unpaused gameplay', () => {
  const clock = new ActiveClock();
  assert.equal(clock.read(4200), 0);
  clock.start(5000);
  clock.pause('hidden', true, 5420);
  assert.equal(clock.read(10420), 420);
  clock.pause('hidden', false, 10420);
  assert.equal(clock.read(10530), 530);
});

test('a saved tab reconstructs the same moves, effects, chase progress and terminal state', () => {
  const dateKey = '2026-01-01';
  const run = createRun(generateMaze(dateKey));
  for (const [index, direction] of (
    [
      'south',
      'south',
      'east',
      'east',
    ] satisfies import('../src/shared/types.ts').Direction[]
  ).entries()) {
    assert.ok(moveRun(run, direction, index * 110));
  }
  advanceRun(run, 1450);
  const snapshot: SessionSnapshot = {
    version: 1,
    owner: null,
    daily: { dateKey },
    clientRunId: 'tab-snapshot',
    start: { dateKey, runId: null, mode: 'practice' },
    moves: run.moves,
    timeMs: run.timeMs,
  };
  assert.deepEqual(restoreRun(JSON.parse(JSON.stringify(snapshot))), run);
  advanceRun(run, 8000);
  assert.deepEqual(restoreRun({ ...snapshot, timeMs: run.timeMs }), run);
  assert.equal(
    restoreRun({ ...snapshot, moves: [{ direction: 'east', timeMs: 0 }] }),
    null
  );
});

test('a restored run stays dated through the UTC grace window', () => {
  const oldDate = '2026-01-01';
  const today = '2026-01-02';
  assert.equal(
    canRestoreDate(oldDate, today, Date.parse(today) + GRACE_MS - 1, GRACE_MS),
    true
  );
  assert.equal(
    canRestoreDate(oldDate, today, Date.parse(today) + GRACE_MS, GRACE_MS),
    false
  );
  assert.equal(
    canRestoreDate(today, today, Date.parse(today) + GRACE_MS, GRACE_MS),
    true
  );
  assert.equal(
    escapeRate({ attempts: 180, escapes: 64 }),
    'First-run escape rate: 36% (64/180)'
  );
  assert.equal(escapeRate({ attempts: 0, escapes: 0 }), 'No finished runs yet');
});
