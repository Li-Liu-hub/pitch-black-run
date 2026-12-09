import { randomUUID } from 'node:crypto';
import type { Runner } from '../../shared/loadout.ts';
import type {
  DailyResponse,
  LeaderboardEntry,
  StartRequest,
  StartResponse,
  UserDailyStats,
} from '../../shared/api.ts';
import { dateKeyAt, DAY_MS, rulesForDate } from '../../shared/constants.ts';
import type { Outcome } from '../../shared/engine.ts';
import {
  dailyExpiration,
  dailyKey,
  mutate,
  parseStored,
  runExpiration,
  runKey,
  userKey,
  type Store,
} from './store.ts';

export type Identity = { userId: string; username: string };
export type PlayerDay = {
  firstRunId: string | null;
  firstRunOutcome: Outcome | null;
};
export type StoredRun = {
  runId: string;
  mode: 'first' | 'replay';
  runner?: Runner;
};
export type GameDependencies = {
  store: Store;
  now: () => number;
  identity: () => Promise<Identity | null>;
};

export class GameError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 413;

  constructor(status: GameError['status'], message: string) {
    super(message);
    this.status = status;
  }
}

export const emptyPlayer = (): PlayerDay => ({
  firstRunId: null,
  firstRunOutcome: null,
});
export const readPlayer = async (store: Store, key: string) =>
  parseStored(await store.get(key), emptyPlayer());

export function userStats(
  identity: Identity | null,
  player: PlayerDay,
  bestScore: number,
  streak = 0,
  bestStreak = 0
): UserDailyStats {
  return {
    username: identity?.username ?? null,
    streak,
    bestStreak,
    bestScoreToday: bestScore,
    hasStartedFirstRunToday: player.firstRunId !== null,
    hasFinishedFirstRunToday: player.firstRunOutcome !== null,
    firstRunOutcome: player.firstRunOutcome,
  };
}

export async function topScores(
  store: Store,
  dateKey: string,
  limit = rulesForDate(dateKey).LEADERBOARD_LIMIT
) {
  const rows = await store.zRange(dailyKey(dateKey, 'lb'), 0, limit - 1, {
    by: 'rank',
    reverse: true,
  });
  const scores = await Promise.all(
    rows.map(async ({ member }) => {
      const data = await store.hGet(dailyKey(dateKey, 'lb_detail'), member);
      return {
        member,
        entry: parseStored<LeaderboardEntry | null>(data, null),
      };
    })
  );
  return scores.flatMap(({ member, entry }) =>
    entry ? [{ member, entry }] : []
  );
}

export const winKey = (userId: string) => `pbr:user:${userId}:wins`;

export function currentStreak(
  wins: ReadonlySet<string>,
  asOf: string,
  caughtToday: boolean
): number {
  if (caughtToday) return 0;
  let cursor = Date.parse(asOf);
  if (!wins.has(asOf)) cursor -= DAY_MS;
  let streak = 0;
  while (wins.has(dateKeyAt(cursor))) {
    streak++;
    cursor -= DAY_MS;
  }
  return streak;
}

export async function daily(deps: GameDependencies): Promise<DailyResponse> {
  const { store } = deps;
  const dateKey = dateKeyAt(deps.now());
  const identity = await deps.identity();
  const [meta, top, player, best, wins, bestStreak] =
    await Promise.all([
      store.hGetAll(dailyKey(dateKey, 'meta')),
      topScores(store, dateKey),
      identity
        ? readPlayer(store, userKey(dateKey, identity.userId))
        : emptyPlayer(),
      identity
        ? store.hGet(dailyKey(dateKey, 'lb_detail'), identity.userId)
        : undefined,
      identity ? store.hGetAll(winKey(identity.userId)) : {},
      identity
        ? store.hGet(`pbr:user:${identity.userId}:stats`, 'bestStreak')
        : undefined,
    ]);
  return {
    dateKey,
    dailyStats: {
      attempts: Number(meta.attempts ?? 0),
      escapes: Number(meta.escapes ?? 0),
    },
    leaderboard: top.map(({ entry }) => entry),
    user: userStats(
      identity,
      player,
      parseStored<LeaderboardEntry | null>(best, null)?.score ?? 0,
      currentStreak(
        new Set(Object.keys(wins)),
        dateKey,
        player.firstRunOutcome === 'caught'
      ),
      Number(bestStreak ?? 0)
    ),
  };
}

export async function start(
  deps: GameDependencies,
  { dateKey, clientRunId, runner }: StartRequest
): Promise<StartResponse> {
  const loadout = rulesForDate(dateKey).LOADOUT_ENABLED;
  if (loadout && !runner)
    throw new GameError(400, 'Select a runner before starting.');
  const identity = await deps.identity();
  if (!identity) {
    if (dateKey !== dateKeyAt(deps.now()))
      throw new GameError(409, 'The daily maze has changed.');
    return { runId: null, dateKey, mode: 'practice' };
  }
  const { store } = deps;
  const playerKey = userKey(dateKey, identity.userId);
  const key = runKey(identity.userId, dateKey, clientRunId);
  return mutate(store, [key, playerKey], async () => {
    const existing = parseStored<StoredRun | null>(await store.get(key), null);
    if (existing) {
      if (loadout && existing.runner !== runner)
        throw new GameError(409, 'The runner for this attempt is already set.');
      return { value: { runId: existing.runId, dateKey, mode: existing.mode } };
    }
    if (dateKey !== dateKeyAt(deps.now()))
      throw new GameError(409, 'The daily maze has changed.');
    const player = await readPlayer(store, playerKey);
    const mode = player.firstRunId ? 'replay' : 'first';
    // The player/date-scoped key validates the client ID; the suffix is server-issued.
    const runId = `${clientRunId}.${randomUUID()}`;
    return {
      value: { runId, dateKey, mode },
      write: async (tx) => {
        if (mode === 'first') {
          await tx.set(
            playerKey,
            JSON.stringify({ ...player, firstRunId: runId }),
            { expiration: dailyExpiration(dateKey) }
          );
        }
        await tx.set(
          key,
          JSON.stringify({ runId, mode, ...(loadout ? { runner } : {}) }),
          {
            expiration: runExpiration(dateKey),
          }
        );
      },
    };
  });
}
