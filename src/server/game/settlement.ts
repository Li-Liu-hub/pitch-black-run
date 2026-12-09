import { createHash } from 'node:crypto';
import type {
  DeathRequest,
  FinishRequest,
  FinishResponse,
  LeaderboardEntry,
} from '../../shared/api.ts';
import {
  dateKeyAt,
  DAY_MS,
  rulesForDate,
  type Rules,
} from '../../shared/constants.ts';
import {
  advanceRun,
  createRun,
  replayActions,
  type Move,
  type Run,
  type RunAction,
} from '../../shared/engine.ts';
import { MAX_LOADOUT_TIME_MS } from '../../shared/arsenal.ts';
import {
  coordKey,
  generateMaze,
  isPath,
  sameCoord,
} from '../../shared/maze.ts';
import { scoreRun } from '../../shared/share.ts';
import type { DailyMaze } from '../../shared/types.ts';
import {
  currentStreak,
  GameError,
  readPlayer,
  topScores,
  userStats,
  winKey,
  type GameDependencies,
  type Identity,
  type StoredRun,
} from './daily.ts';
import {
  dailyExpiration,
  dailyKey,
  dailyTtl,
  graceEnd,
  mutate,
  parseStored,
  runExpiration,
  runKey,
  userKey,
  type Store,
} from './store.ts';

export type FinalInput =
  | { outcome: 'escaped'; request: FinishRequest }
  | { outcome: 'caught'; request: DeathRequest };
type FinishedRun = StoredRun & {
  moves?: readonly Move[];
  actions?: readonly RunAction[];
  final?: { fingerprint: string; receipt: FinishResponse };
};

export async function readRun(
  store: Store,
  identity: Identity,
  request: Pick<FinishRequest, 'runId' | 'dateKey'>
) {
  const key = runKey(
    identity.userId,
    request.dateKey,
    request.runId.split('.')[0] ?? ''
  );
  const record = parseStored<FinishedRun | null>(await store.get(key), null);
  if (!record || record.runId !== request.runId)
    throw new GameError(404, 'Run not found.');
  return record;
}

export function matchesAction(action: RunAction, other: RunAction | undefined) {
  if (!other || action.timeMs !== other.timeMs) return false;
  return 'direction' in action
    ? 'direction' in other && action.direction === other.direction
    : 'ability' in other && action.ability === other.ability;
}

export function validateFinish(
  input: FinalInput,
  maze: DailyMaze,
  rules: Rules
) {
  const { steps, timeMs, relics } = input.request;
  const minSteps =
    input.outcome === 'escaped' ? maze.optimalSteps : rules.MONSTER_SPAWN_STEP;
  if (
    steps < minSteps ||
    relics > maze.totalRelics ||
    (input.outcome === 'escaped' && relics < rules.EXIT_RELIC_GOAL) ||
    timeMs < (steps - 1) * rules.MOVE_COOLDOWN_MS ||
    (input.outcome === 'caught' && !isPath(maze, input.request))
  ) {
    throw new GameError(400, 'The result does not match the daily maze.');
  }
}

const compare = (
  a: { member: string; score: number },
  b: { member: string; score: number }
) =>
  b.score - a.score ||
  (a.member === b.member ? 0 : a.member > b.member ? -1 : 1);

async function rankFor(
  store: Store,
  key: string,
  member: { member: string; score: number }
) {
  let low = 0;
  let high = await store.zCard(key);
  // Binary search Redis's descending score and reverse lexicographic ordering.
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const [row] = await store.zRange(key, middle, middle, {
      by: 'rank',
      reverse: true,
    });
    if (row && compare(row, member) < 0) low = middle + 1;
    else high = middle;
  }
  return low + 1;
}

function consecutiveAround(wins: ReadonlySet<string>, dateKey: string) {
  let length = 1;
  const date = Date.parse(dateKey);
  for (const sign of [-1, 1]) {
    for (
      let time = date + DAY_MS * sign;
      wins.has(dateKeyAt(time));
      time += DAY_MS * sign
    )
      length++;
  }
  return length;
}

export async function settle(
  deps: GameDependencies,
  input: FinalInput
): Promise<FinishResponse> {
  const identity = await deps.identity();
  if (!identity) throw new GameError(403, 'Sign in to save a run.');
  const { store } = deps;
  const { outcome, request } = input;
  const { dateKey, runId, relics, timeMs, steps } = request;
  const { userId, username } = identity;
  const key = runKey(userId, dateKey, runId.split('.')[0] ?? '');
  const playerKey = userKey(dateKey, userId);
  const metaKey = dailyKey(dateKey, 'meta');
  const boardKey = dailyKey(dateKey, 'lb');
  const detailsKey = dailyKey(dateKey, 'lb_detail');
  const winsKey = winKey(userId);
  const statsKey = `pbr:user:${userId}:stats`;
  const now = deps.now();
  const today = dateKeyAt(now);
  const todayKey = userKey(today, userId);
  const deathCell = input.outcome === 'caught' ? coordKey(input.request) : null;
  const rules = rulesForDate(dateKey);
  const maze = generateMaze(dateKey, rules);
  const trace = rules.LOADOUT_ENABLED ? request.actions : undefined;
  const traceHash = trace
    ? createHash('sha256').update(JSON.stringify(trace)).digest('hex')
    : null;
  const fingerprint = JSON.stringify([
    outcome,
    steps,
    relics,
    timeMs,
    deathCell,
    ...(rules.LOADOUT_ENABLED ? [traceHash] : []),
  ]);
  let verified: Run | null = null;

  return mutate(
    store,
    [
      ...new Set([
        key,
        playerKey,
        todayKey,
        metaKey,
        boardKey,
        detailsKey,
        winsKey,
        statsKey,
      ]),
    ],
    async () => {
      const run = await readRun(store, identity, request);
      if (run.final) {
        if (run.final.fingerprint !== fingerprint)
          throw new GameError(409, 'A different result was already saved.');
        return { value: run.final.receipt };
      }
      if (deps.now() >= graceEnd(dateKey))
        throw new GameError(409, 'The window for saving this run has closed.');
      if (rules.LOADOUT_ENABLED) {
        if (!trace || !run.runner || timeMs > MAX_LOADOUT_TIME_MS)
          throw new GameError(
            400,
            'A valid action log is required to save this loadout run.'
          );
        if (
          run.actions?.some(
            (action, index) => !matchesAction(action, trace[index])
          )
        )
          throw new GameError(
            409,
            'The result no longer matches the saved trail.'
          );
        if (!verified) {
          const replay = createRun(maze, rules, run.runner);
          if (!replayActions(replay, trace))
            throw new GameError(
              400,
              'The action log contains an invalid move or ability.'
            );
          advanceRun(replay, timeMs);
          if (
            replay.status !== outcome ||
            replay.timeMs !== timeMs ||
            replay.moves.length !== steps ||
            replay.relics !== relics ||
            (input.outcome === 'caught' &&
              !sameCoord(replay.player, input.request))
          )
            throw new GameError(
              400,
              'The result does not match the replayed run.'
            );
          verified = replay;
        }
      } else {
        validateFinish(input, maze, rules);
      }
      const [
        player,
        meta,
        top,
        bestRaw,
        winsRaw,
        previousStreak,
        livePlayer,
      ] = await Promise.all([
        readPlayer(store, playerKey),
        store.hGetAll(metaKey),
        topScores(store, dateKey),
        store.hGet(detailsKey, userId),
        store.hGetAll(winsKey),
        store.hGet(statsKey, 'bestStreak'),
        todayKey === playerKey ? null : readPlayer(store, todayKey),
      ]);

      const isFirstRun = run.mode === 'first';
      if (isFirstRun && player.firstRunId !== runId)
        throw new GameError(409, 'First-run ownership has changed.');
      const score = scoreRun(
        outcome,
        relics,
        timeMs,
        run.mode,
        rules,
        verified?.kit?.styleScore ?? 0
      );
      const escaped = outcome === 'escaped';
      const priorBest = parseStored<LeaderboardEntry | null>(bestRaw, null);
      const isNewBest = escaped && (!priorBest || score > priorBest.score);
      const entry: LeaderboardEntry = { username, score, timeMs, relics };
      const board = isNewBest
        ? [
            ...top.filter(({ member }) => member !== userId),
            { member: userId, entry },
          ]
            .sort((a, b) =>
              compare(
                { member: a.member, score: a.entry.score },
                { member: b.member, score: b.entry.score }
              )
            )
            .slice(0, rules.LEADERBOARD_LIMIT)
        : top;
      const dailyStats = {
        attempts: Number(meta.attempts ?? 0) + Number(isFirstRun),
        escapes: Number(meta.escapes ?? 0) + Number(isFirstRun && escaped),
      };
      const wins = new Set(Object.keys(winsRaw));
      const awardedWin = isFirstRun && escaped;
      if (awardedWin) wins.add(dateKey);
      const bestStreak = Math.max(
        Number(previousStreak ?? 0),
        awardedWin ? consecutiveAround(wins, dateKey) : 0
      );
      const updatedPlayer = {
        ...player,
        ...(isFirstRun ? { firstRunOutcome: outcome } : {}),
      };
      const streak = currentStreak(
        wins,
        today,
        (livePlayer ?? updatedPlayer).firstRunOutcome === 'caught'
      );
      const common = {
        isFirstRun,
        dailyStats,
        leaderboard: board.map(({ entry }) => entry),
        user: userStats(
          identity,
          updatedPlayer,
          isNewBest ? score : (priorBest?.score ?? 0),
          streak,
          bestStreak
        ),
      };
      const receipt: FinishResponse = escaped
        ? {
            ...common,
            outcome: 'escaped',
            score,
            isNewBest,
            rank: await rankFor(store, boardKey, {
              member: userId,
              score: isNewBest ? score : priorBest!.score,
            }),
          }
        : {
            ...common,
            outcome: 'caught',
            score: 0,
          };
      return {
        value: receipt,
        write: async (tx) => {
          const ttl = dailyTtl(dateKey, now);
          if (isFirstRun) {
            await tx.set(playerKey, JSON.stringify(updatedPlayer), {
              expiration: dailyExpiration(dateKey),
            });
          }
          if (isFirstRun) {
            await tx.hSet(metaKey, {
              attempts: String(dailyStats.attempts),
              escapes: String(dailyStats.escapes),
            });
            await tx.expire(metaKey, ttl);
            if (awardedWin) await tx.hSet(winsKey, { [dateKey]: '1' });
            await tx.hSet(statsKey, {
              streak: String(streak),
              bestStreak: String(bestStreak),
              asOf: today,
            });
          }
          if (isNewBest) {
            await tx.zAdd(boardKey, { member: userId, score });
            await tx.hSet(detailsKey, { [userId]: JSON.stringify(entry) });
            await tx.expire(boardKey, ttl);
            await tx.expire(detailsKey, ttl);
          }
          await tx.set(
            key,
            JSON.stringify({
              ...run,
              ...(verified ? { actions: trace } : {}),
              final: { fingerprint, receipt },
            }),
            { expiration: runExpiration(dateKey) }
          );
        },
      };
    }
  );
}
