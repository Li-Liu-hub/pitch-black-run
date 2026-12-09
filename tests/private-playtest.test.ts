import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { gameRoutes } from '../src/server/routes/game.ts';
import { alice, bob, DATE, MemoryRedis } from './fixtures/server.ts';
import type { Identity } from '../src/server/game/daily.ts';

test('the private playtest checks an approved Reddit identity on every API route', async () => {
  let player: Identity | null = null;
  let checks = 0;
  const store = new MemoryRedis();
  const app = new Hono().route(
    '/api',
    gameRoutes(
      {
        store,
        now: () => Date.parse(DATE),
        identity: async () => player,
      },
      async ({ userId }) => {
        checks++;
        return userId === alice.userId;
      }
    )
  );
  const paths = [
    ['GET', '/daily'],
    ['POST', '/complete'],
    ['POST', '/death'],
    ['POST', '/run/start'],
  ];

  for (const identity of [null, bob]) {
    player = identity;
    for (const [method, path] of paths) {
      const response = await app.request('/api' + path, {
        method,
        headers: { 'x-user-id': alice.userId },
      });
      assert.equal(response.status, 403, method + ' ' + path);
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    }
  }
  assert.equal(checks, paths.length);
  assert.equal(store.commits, 0);

  player = alice;
  const daily = await app.request('/api/daily');
  assert.equal(daily.status, 200);
  assert.equal((await daily.json()).user.username, alice.username);
});
