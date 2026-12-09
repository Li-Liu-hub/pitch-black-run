import type { Context } from 'hono';
import { Hono } from 'hono';
import { DIRECTIONS, isDateKey } from '../../shared/constants.ts';
import { MAX_RUN_ACTIONS } from '../../shared/arsenal.ts';
import type { Move, RunAction } from '../../shared/engine.ts';
import { RUNNERS } from '../../shared/loadout.ts';
import {
  daily,
  GameError,
  start,
  type GameDependencies,
  type Identity,
} from '../game/daily.ts';
import { settle } from '../game/settlement.ts';

function parseMove(entry: unknown): Move {
  if (!object(entry) || !integer(entry.timeMs))
    throw new GameError(400, 'Invalid move timestamp.');
  const direction = DIRECTIONS.find(
    (candidate) => candidate === entry.direction
  );
  if (!direction) throw new GameError(400, 'Invalid move direction.');
  return { direction, timeMs: entry.timeMs };
}

function parseActions(value: unknown): RunAction[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_RUN_ACTIONS)
    throw new GameError(400, 'Invalid action log.');
  return value.map((entry: unknown) => {
    if (object(entry) && 'ability' in entry) {
      const { ability, timeMs } = entry;
      if (
        !integer(timeMs) ||
        (ability !== 'skill' && ability !== 'flare' && ability !== 'flash')
      )
        throw new GameError(400, 'Invalid ability action.');
      return { ability, timeMs };
    }
    return parseMove(entry);
  });
}

export const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const clientId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);

export const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export const validRunId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[A-Za-z0-9_-]{1,80}\.[a-f0-9-]{36}$/.test(value);

export async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await c.req.json();
    if (object(value)) return value;
  } catch {
    // Invalid JSON and non-object bodies have the same public response.
  }
  throw new GameError(400, 'Expected a JSON object.');
}

export function gameRoutes(
  deps: GameDependencies,
  canPlay?: (identity: Identity) => Promise<boolean>
) {
  const routes = new Hono<{ Variables: { game: GameDependencies } }>();
  routes.onError((error, c) => {
    if (error instanceof GameError)
      return c.json({ status: 'error', message: error.message }, error.status);
    console.error('Pitch Black Run request failed', error);
    return c.json(
      {
        status: 'error',
        message: 'Could not reach the game service. Try again.',
      },
      503
    );
  });
  routes.use('*', async (c, next) => {
    if (!canPlay) {
      c.set('game', deps);
      return next();
    }
    c.header('Cache-Control', 'private, no-store');
    const identity = await deps.identity();
    if (!identity || !(await canPlay(identity)))
      throw new GameError(403, 'This game is a private playtest.');
    c.set('game', { ...deps, identity: async () => identity });
    return next();
  });
  routes.get('/daily', async (c) => c.json(await daily(c.var.game)));
  routes.post('/run/start', async (c) => {
    const { dateKey, clientRunId, runner } = await body(c);
    if (!isDateKey(dateKey) || !clientId(clientRunId))
      throw new GameError(400, 'Invalid date or run ID.');
    const selected = RUNNERS.find((name) => name === runner);
    if (runner !== undefined && !selected)
      throw new GameError(400, 'Invalid runner.');
    return c.json(
      await start(c.var.game, {
        dateKey,
        clientRunId,
        ...(selected ? { runner: selected } : {}),
      })
    );
  });
  for (const outcome of ['escaped', 'caught'] satisfies (
    'escaped' | 'caught'
  )[]) {
    routes.post(outcome === 'escaped' ? '/complete' : '/death', async (c) => {
      const { dateKey, runId, steps, relics, timeMs, x, y, actions } =
        await body(c);
      if (
        !isDateKey(dateKey) ||
        !validRunId(runId) ||
        !integer(steps) ||
        !integer(relics) ||
        !integer(timeMs)
      ) {
        throw new GameError(400, 'Invalid run result.');
      }
      const request = {
        dateKey,
        runId,
        steps,
        relics,
        timeMs,
        actions: parseActions(actions),
      };
      if (outcome === 'escaped')
        return c.json(await settle(c.var.game, { outcome, request }));
      if (!integer(x) || !integer(y))
        throw new GameError(400, 'Invalid death coordinates.');
      return c.json(
        await settle(c.var.game, { outcome, request: { ...request, x, y } })
      );
    });
  }
  return routes;
}
