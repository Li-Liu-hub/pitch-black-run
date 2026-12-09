import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  alice,
  bob,
  DATE,
  fixture,
  twoCommitsMeet,
} from './fixtures/server.ts';

test('daily is read-only for visitors and players and is shared across posts within an installation', async () => {
  const app = fixture();
  const [visitor, player] = await Promise.all([
    app.client(null)('/daily'),
    app.client()('/daily'),
  ]);
  const data = await player.json();
  assert.deepEqual(data.dailyStats, { attempts: 0, escapes: 0 });
  assert.equal(data.user.hasStartedFirstRunToday, false);
  assert.equal((await visitor.json()).user.username, null);
  assert.equal(app.store.commits, 0);
  const open = await app.client()('/run/start', 'POST', {
    dateKey: DATE,
    clientRunId: 'claim',
  });
  assert.equal((await open.json()).mode, 'first');
  const sameInstall = await app.client()('/daily');
  assert.equal((await sameInstall.json()).user.hasStartedFirstRunToday, true);
  const other = await fixture().client()('/daily');
  assert.equal((await other.json()).user.hasStartedFirstRunToday, false);
});

test('two concurrent client IDs get one first run; a lost response returns the original run', async () => {
  const app = fixture();
  const client = app.client();
  const open = (clientRunId) =>
    client('/run/start', 'POST', { dateKey: DATE, clientRunId });
  twoCommitsMeet(app.store);
  const [a, b] = await Promise.all([open('first-tab'), open('second-tab')]);
  const first = await a.json();
  const second = await b.json();
  assert.deepEqual([first.mode, second.mode].sort(), ['first', 'replay']);
  assert.equal(app.store.conflicts, 1);
  assert.deepEqual(await (await open('first-tab')).json(), first);
  assert.deepEqual(
    await (await client('/daily')).json().then((data) => data.dailyStats),
    { attempts: 0, escapes: 0 }
  );

  app.store.failAfter = true;
  assert.equal((await open('lost')).status, 503);
  const commits = app.store.commits;
  assert.equal((await (await open('lost')).json()).mode, 'replay');
  assert.equal(app.store.commits, commits);
  app.store.failBefore = true;
  const bobOpen = () =>
    app.client(bob)('/run/start', 'POST', {
      dateKey: DATE,
      clientRunId: 'single',
    });
  assert.equal((await bobOpen()).status, 503);
  assert.equal((await (await bobOpen()).json()).mode, 'first');
});

test('past-date IDs can replay receipts and visitors never claim first runs', async () => {
  const app = fixture();
  const open = (identity, clientRunId) =>
    app.client(identity)('/run/start', 'POST', { dateKey: DATE, clientRunId });
  assert.deepEqual(await (await open(null, 'guest')).json(), {
    runId: null,
    dateKey: DATE,
    mode: 'practice',
  });
  assert.equal(app.store.commits, 0);
  const original = await (await open(alice, 'existing')).json();
  app.setTime('2026-12-15T00:00:00Z');
  assert.deepEqual(await (await open(alice, 'existing')).json(), original);
  assert.equal((await open(alice, 'stale')).status, 409);
  assert.equal((await open(null, 'stale')).status, 409);
});
