import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type { Identity } from '../game/daily.ts';
import { gameRoutes } from './game.ts';

async function identity(): Promise<Identity | null> {
  const { userId } = context;
  if (!userId) return null;
  const username = await reddit.getCurrentUsername();
  return username ? { userId, username } : null;
}

export const api = new Hono().route(
  '/',
  gameRoutes({ store: redis, now: Date.now, identity })
);
