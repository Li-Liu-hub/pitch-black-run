import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyText, resultDetails } from '../src/client/result-client.ts';
import { createRun } from '../src/shared/engine.ts';
import { corridor } from './fixtures/engine.ts';

test('copy tries the browser API and selection in order, then reports failure for manual selection', async () => {
  const text = 'A real game result';
  let called = 0;
  const success = { writeText: async (value) => assert.equal(value, text) };
  const blocked = {
    writeText: async () => {
      throw new Error('clipboard denied');
    },
  };
  const fallback = (value) => {
    called++;
    assert.equal(value, text);
    return true;
  };
  assert.equal(await copyText(text, success, fallback), true);
  assert.equal(called, 0);
  assert.equal(await copyText(text, blocked, fallback), true);
  assert.equal(called, 1);
  assert.equal(await copyText(text, blocked, () => false), false);
  assert.equal(
    await copyText(text, undefined, () => {
      throw new Error('unavailable');
    }),
    false
  );
});

test('results use a confirmed receipt, and local results do not claim a rank', () => {
  const run = createRun(corridor());
  run.status = 'escaped';
  run.relics = 3;
  run.timeMs = 28400;
  run.timeline.push('step', 'relic', 'escaped');
  const user = { username: 'Alice', streak: 2 };
  const daily = { dateKey: run.maze.dateKey, user, leaderboard: [] };
  const start = { mode: 'first', runId: 'run', dateKey: daily.dateKey };
  const pending = resultDetails(run, daily, start, null, 'saving')!;
  assert.equal(pending.canCopy, false);
  assert.match(pending.statusText, /Saving/);

  const receipt = {
    outcome: 'escaped',
    isNewBest: true,
    isFirstRun: true,
    score: 1966,
    rank: 6,
    user: { ...user, streak: 3 },
    leaderboard: [],
  };
  const saved = resultDetails(run, daily, start, receipt, 'saved')!;
  assert.equal(saved.score, 1966);
  assert.match(saved.statusText, /Rank #6/);
  assert.match(saved.text, /1,966 \(First Run\)/);
  assert.match(saved.text, /Streak: 3/);
  const offline = resultDetails(run, daily, start, null, 'failed')!;
  assert.equal(offline.canCopy, true);
  assert.match(offline.statusText, /Local result/);
  assert.doesNotMatch(offline.text, /Rank|First Run/);

  const guest = resultDetails(
    run,
    { ...daily, user: { username: null } },
    null,
    null,
    'idle'
  )!;
  assert.equal(guest.streak, 0);
  assert.match(guest.text, /1,766 \(Practice\)/);
});
