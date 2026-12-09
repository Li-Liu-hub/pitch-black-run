import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineRules } from '../src/shared/constants.ts';
import { generateMaze } from '../src/shared/maze.ts';
import { validateFinish } from '../src/server/game/settlement.ts';
import { dailyKey } from '../src/server/game/store.ts';
import {
  begin,
  bob,
  completion,
  DATE,
  death,
  fixture,
  twoCommitsMeet,
} from './fixtures/server.ts';

test('result inputs reject wrong ownership, invalid values, walls, and times below the configured minimum', async () => {
  const app = fixture();
  const a = app.client();
  const { runId } = await begin(a, 'validation');
  const maze = generateMaze(DATE);
  const fastest = {
    ...completion(runId),
    steps: maze.optimalSteps,
    timeMs: (maze.optimalSteps - 1) * 110,
  };
  for (const patch of [
    { steps: -1 },
    { timeMs: 12.5 },
    { relics: 6 },
    { steps: fastest.steps - 1 },
    { timeMs: fastest.timeMs - 1 },
  ]) {
    assert.equal(
      (await a('/complete', 'POST', { ...fastest, ...patch })).status,
      400
    );
  }
  for (const patch of [{ x: 0 }, { steps: 3 }]) {
    assert.equal(
      (await a('/death', 'POST', { ...death(runId), ...patch })).status,
      400
    );
  }
  assert.equal(
    (await app.client(bob)('/complete', 'POST', fastest)).status,
    404
  );
  assert.equal(
    (await app.client(null)('/complete', 'POST', fastest)).status,
    403
  );
  assert.equal(app.store.commits, 1);
  assert.equal((await a('/complete', 'POST', fastest)).status, 200);
  const alternate = defineRules({
    MAZE_SIZE: 17,
    MOVE_COOLDOWN_MS: 150,
    MONSTER_BASE_TICK_MS: 1200,
    MUD_LOCK_MS: 500,
  });
  const alternateMaze = generateMaze(DATE, alternate);
  const request = {
    ...fastest,
    steps: alternateMaze.optimalSteps,
    timeMs: (alternateMaze.optimalSteps - 1) * 150,
  };
  assert.doesNotThrow(() =>
    validateFinish({ outcome: 'escaped', request }, alternateMaze, alternate)
  );
  assert.throws(() =>
    validateFinish(
      {
        outcome: 'escaped',
        request: { ...request, timeMs: request.timeMs - 1 },
      },
      alternateMaze,
      alternate
    )
  );
});

test('concurrent results commit exactly once and lost responses return the original receipt', async () => {
  const app = fixture();
  const client = app.client();
  const { runId } = await begin(client, 'concurrent');
  const payload = death(runId);
  const submit = () => client('/death', 'POST', payload);
  app.store.throwOnConflict = true;
  twoCommitsMeet(app.store);
  const [one, two] = await Promise.all([submit(), submit()]);
  const receipt = await one.json();
  assert.deepEqual(await two.json(), receipt);
  assert.equal(app.store.conflicts, 1);
  assert.equal(receipt.score, 0);
  assert.deepEqual(receipt.dailyStats, { attempts: 1, escapes: 0 });
  assert.equal(
    (await client('/complete', 'POST', completion(runId))).status,
    409
  );
  assert.equal(
    (await client('/death', 'POST', { ...payload, timeMs: payload.timeMs + 1 }))
      .status,
    409
  );

  const retry = await begin(client, 'lost');
  app.store.failAfter = true;
  assert.equal(
    (await client('/complete', 'POST', completion(retry.runId))).status,
    503
  );
  const retried = await (
    await client('/complete', 'POST', completion(retry.runId))
  ).json();
  assert.equal(retried.score, 1766);
  assert.equal(retried.user.streak, 0);
  assert.equal(retried.user.firstRunOutcome, 'caught');
  assert.deepEqual(retried.dailyStats, { attempts: 1, escapes: 0 });
  assert.deepEqual(
    await (await client('/complete', 'POST', completion(retry.runId))).json(),
    retried
  );
});

test('the leaderboard keeps each best, preserves ties, and returns Redis rank including players outside Top 5', async () => {
  const app = fixture();
  const client = app.client();
  const { runId } = await begin(client, 'first');
  const first = await (
    await client('/complete', 'POST', completion(runId))
  ).json();
  assert.equal(first.score, 1966);
  const replay = await begin(client, 'lower');
  const lower = await (
    await client('/complete', 'POST', completion(replay.runId))
  ).json();
  assert.equal(lower.score, 1766);
  assert.equal(lower.isNewBest, false);
  const equal = await begin(client, 'equal');
  const tie = await (
    await client('/complete', 'POST', {
      ...completion(equal.runId),
      relics: 5,
      timeMs: 38400,
    })
  ).json();
  assert.equal(tie.score, first.score);
  assert.equal(tie.leaderboard[0].timeMs, 28400);
  const best = await begin(client, 'best');
  const improved = await (
    await client('/complete', 'POST', {
      ...completion(best.runId),
      relics: 5,
      timeMs: 20000,
    })
  ).json();
  assert.equal(improved.score, 2150);
  assert.equal(improved.isNewBest, true);

  for (const id of ['b', 'c', 'd', 'e', 'f', 'g']) {
    const user = app.client({ userId: 't2_' + id, username: id.toUpperCase() });
    const opened = await begin(user, id);
    const result = await (
      await user('/complete', 'POST', completion(opened.runId))
    ).json();
    assert.equal(result.rank, 2);
  }
  const other = app.client({ userId: 't2_a', username: 'A' });
  const opened = await begin(other, 'outside');
  const result = await (
    await other('/complete', 'POST', completion(opened.runId))
  ).json();
  assert.equal(result.rank, 8);
  assert.deepEqual(
    result.leaderboard.map(({ username }) => username),
    ['Alice', 'G', 'F', 'E', 'D']
  );
});

test('late first runs link consecutive dates, retain receipts after grace, and reset after missing a day', async () => {
  const app = fixture();
  const client = app.client();
  const old = await begin(client, 'old');
  const tooLate = await begin(app.client(bob), 'too-late');
  const nextDate = '2026-01-02';
  app.setTime(nextDate + 'T00:09:59.999Z');
  const next = await begin(client, 'next', nextDate);
  const today = await (
    await client('/complete', 'POST', completion(next.runId, nextDate))
  ).json();
  assert.equal(today.user.streak, 1);
  const late = await (
    await client('/complete', 'POST', completion(old.runId))
  ).json();
  assert.equal(late.user.streak, 2);
  assert.equal(late.user.bestStreak, 2);
  app.setTime(nextDate + 'T00:10:00.000Z');
  assert.deepEqual(
    await (await client('/complete', 'POST', completion(old.runId))).json(),
    late
  );
  assert.equal(
    (await app.client(bob)('/complete', 'POST', completion(tooLate.runId)))
      .status,
    409
  );
  const data = await (await client('/daily')).json();
  assert.equal(data.user.streak, 2);
  assert.deepEqual(data.dailyStats, { attempts: 1, escapes: 1 });
  app.setTime('2026-01-03');
  assert.equal((await (await client('/daily')).json()).user.streak, 2);
  app.setTime('2026-01-04');
  assert.equal((await (await client('/daily')).json()).user.streak, 0);
  const fresh = await begin(client, 'after-gap', '2026-01-04');
  assert.equal(
    (
      await (
        await client('/complete', 'POST', completion(fresh.runId, '2026-01-04'))
      ).json()
    ).user.streak,
    1
  );
});
