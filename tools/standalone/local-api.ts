import type {
  DailyResponse,
  FinishResponse,
  LeaderboardEntry,
  StartResponse,
} from '../../src/shared/api.ts';
import {
  dateKeyAt,
  DAY_MS,
  DIRECTIONS,
  GRACE_MS,
  isDateKey,
  rulesForDate,
} from '../../src/shared/constants.ts';
import {
  advanceRun,
  createRun,
  replayActions,
  type Move,
  type Outcome,
  type RunAction,
} from '../../src/shared/engine.ts';
import { MAX_LOADOUT_TIME_MS } from '../../src/shared/arsenal.ts';
import { RUNNERS, type Runner } from '../../src/shared/loadout.ts';
import {
  coordKey,
  generateMaze,
  isPath,
  sameCoord,
} from '../../src/shared/maze.ts';
import { scoreRun } from '../../src/shared/share.ts';
import { LOCAL_API_TEXT } from '../../src/client/locale.ts';

type StoredDay = {
  attempts: number;
  escapes: number;
  firstRunId: string | null;
  firstRunOutcome: Outcome | null;
  leaderboard: LeaderboardEntry[];
  bestScore: number;
  runs: Record<
    string,
    {
      runId: string;
      mode: 'first' | 'replay';
      runner?: Runner;
      moves?: Move[];
      actions?: RunAction[];
      final?: { fingerprint: string; receipt: FinishResponse };
    }
  >;
};

type StandaloneStore = {
  username: string;
  wins: string[];
  bestStreak: number;
  days: Record<string, StoredDay>;
};

const STORE_KEY = 'pbr:standalone:store:v1';

function emptyDay(): StoredDay {
  return {
    attempts: 0,
    escapes: 0,
    firstRunId: null,
    firstRunOutcome: null,
    leaderboard: [],
    bestScore: 0,
    runs: {},
  };
}

function loadStore(): StandaloneStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && isRecord(parsed.days)) {
        return {
          username:
            typeof parsed.username === 'string' && parsed.username
              ? parsed.username
              : LOCAL_API_TEXT.defaultUser,
          wins: Array.isArray(parsed.wins)
            ? parsed.wins.filter((d): d is string => typeof d === 'string')
            : [],
          bestStreak:
            typeof parsed.bestStreak === 'number' &&
            Number.isFinite(parsed.bestStreak)
              ? parsed.bestStreak
              : 0,
          days: Object.fromEntries(
            Object.entries(parsed.days).map(([k, v]) => [
              k,
              normalizeDay(v),
            ])
          ),
        };
      }
    }
  } catch {
    // Ignore storage read failures and run in-memory.
  }
  return {
    username: LOCAL_API_TEXT.defaultUser,
    wins: [],
    bestStreak: 0,
    days: {},
  };
}

function normalizeDay(raw: unknown): StoredDay {
  const base = emptyDay();
  if (!isRecord(raw)) return base;
  return {
    attempts: typeof raw.attempts === 'number' ? raw.attempts : 0,
    escapes: typeof raw.escapes === 'number' ? raw.escapes : 0,
    firstRunId: typeof raw.firstRunId === 'string' ? raw.firstRunId : null,
    firstRunOutcome:
      raw.firstRunOutcome === 'escaped' || raw.firstRunOutcome === 'caught'
        ? raw.firstRunOutcome
        : null,
    leaderboard: Array.isArray(raw.leaderboard)
      ? raw.leaderboard.filter(isBoardEntry)
      : [],
    bestScore: typeof raw.bestScore === 'number' ? raw.bestScore : 0,
    runs: isRecord(raw.runs) ? normalizeRunsMap(raw.runs) : {},
  };
}

function isBoardEntry(val: unknown): val is LeaderboardEntry {
  return (
    isRecord(val) &&
    typeof val.username === 'string' &&
    typeof val.score === 'number' &&
    typeof val.timeMs === 'number' &&
    typeof val.relics === 'number'
  );
}

function normalizeRunsMap(
  rec: Record<string, unknown>
): StoredDay['runs'] {
  const out: StoredDay['runs'] = {};
  for (const [k, v] of Object.entries(rec)) {
    if (!isRecord(v) || typeof v.runId !== 'string') continue;
    const mode = v.mode === 'first' ? 'first' : 'replay';
    const runner = RUNNERS.find((r) => r === v.runner);
    out[k] = {
      runId: v.runId,
      mode,
      ...(runner ? { runner } : {}),
    };
  }
  return out;
}

let memoryStore: StandaloneStore | null = null;

function getStore() {
  memoryStore ??= loadStore();
  return memoryStore;
}

function saveStore(store: StandaloneStore) {
  memoryStore = store;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // Offline sandbox may disable localStorage.
  }
}

function dayState(store: StandaloneStore, dateKey: string) {
  return (store.days[dateKey] ??= emptyDay());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function currentStreak(
  wins: ReadonlySet<string>,
  asOf: string,
  caughtToday: boolean
) {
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

function buildDaily(store: StandaloneStore, dateKey: string): DailyResponse {
  const day = dayState(store, dateKey);
  const wins = new Set(store.wins);
  return {
    dateKey,
    dailyStats: { attempts: day.attempts, escapes: day.escapes },
    leaderboard: day.leaderboard,
    user: {
      username: store.username,
      streak: currentStreak(
        wins,
        dateKey,
        day.firstRunOutcome === 'caught'
      ),
      bestStreak: store.bestStreak,
      bestScoreToday: day.bestScore,
      hasStartedFirstRunToday: day.firstRunId !== null,
      hasFinishedFirstRunToday: day.firstRunOutcome !== null,
      firstRunOutcome: day.firstRunOutcome,
    },
  };
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function apiError(status: number, message: string) {
  return jsonResponse({ status: 'error', message }, status);
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (typeof init?.body !== 'string') return {};
  try {
    const val: unknown = JSON.parse(init.body);
    return isRecord(val) ? val : {};
  } catch {
    return {};
  }
}

function handleDataUri(url: string): Response {
  const comma = url.indexOf(',');
  const header = url.slice(5, comma);
  const data = url.slice(comma + 1);
  const mime = header.split(';')[0] || 'application/octet-stream';
  if (header.includes(';base64')) {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, { status: 200, headers: { 'content-type': mime } });
  }
  return new Response(decodeURIComponent(data), {
    status: 200,
    headers: { 'content-type': mime },
  });
}

function handleApi(url: URL, method: string, init?: RequestInit): Response {
  const path = url.pathname.replace(/^\/api/, '');
  const now = Date.now();
  const today = dateKeyAt(now);
  const store = getStore();

  if (method === 'GET' && path === '/daily') {
    return jsonResponse(buildDaily(store, today));
  }

  if (method === 'POST' && path === '/run/start') {
    const body = parseBody(init);
    const dateKey = typeof body.dateKey === 'string' ? body.dateKey : '';
    const clientRunId =
      typeof body.clientRunId === 'string' ? body.clientRunId : '';
    if (!isDateKey(dateKey) || !clientRunId)
      return apiError(400, LOCAL_API_TEXT.invalidDateOrRun);
    const rules = rulesForDate(dateKey);
    const runner = RUNNERS.find((r) => r === body.runner);
    if (rules.LOADOUT_ENABLED && !runner)
      return apiError(400, LOCAL_API_TEXT.selectRunnerFirst);
    const day = dayState(store, dateKey);
    const existing = day.runs[clientRunId];
    if (existing) {
      const resp: StartResponse = {
        runId: existing.runId,
        dateKey,
        mode: existing.mode,
      };
      return jsonResponse(resp);
    }
    if (dateKey !== today) return apiError(409, LOCAL_API_TEXT.dailyChanged);
    const mode = day.firstRunId ? 'replay' : 'first';
    const runId = `${clientRunId}.${makeUuid()}`;
    if (mode === 'first') day.firstRunId = runId;
    day.runs[clientRunId] = {
      runId,
      mode,
      ...(rules.LOADOUT_ENABLED && runner ? { runner } : {}),
    };
    saveStore(store);
    const resp: StartResponse = { runId, dateKey, mode };
    return jsonResponse(resp);
  }

  if (method === 'POST' && (path === '/complete' || path === '/death')) {
    const outcome: Outcome = path === '/complete' ? 'escaped' : 'caught';
    const body = parseBody(init);
    const dateKey = typeof body.dateKey === 'string' ? body.dateKey : '';
    const runId = typeof body.runId === 'string' ? body.runId : '';
    const steps = typeof body.steps === 'number' ? body.steps : -1;
    const relics = typeof body.relics === 'number' ? body.relics : -1;
    const timeMs = typeof body.timeMs === 'number' ? body.timeMs : -1;
    const x = typeof body.x === 'number' ? body.x : 0;
    const y = typeof body.y === 'number' ? body.y : 0;
    if (!isDateKey(dateKey) || !runId || steps < 0 || relics < 0 || timeMs < 0)
      return apiError(400, LOCAL_API_TEXT.invalidResult);
    if (now >= Date.parse(dateKey) + DAY_MS + GRACE_MS)
      return apiError(409, LOCAL_API_TEXT.windowClosed);

    const day = dayState(store, dateKey);
    const clientId = runId.split('.')[0] ?? '';
    const runRecord = day.runs[clientId];
    if (!runRecord || runRecord.runId !== runId)
      return apiError(404, LOCAL_API_TEXT.runNotFound);

    const fingerprint = JSON.stringify([outcome, steps, relics, timeMs, x, y]);
    if (runRecord.final) {
      if (runRecord.final.fingerprint !== fingerprint)
        return apiError(409, LOCAL_API_TEXT.resultConflict);
      return jsonResponse(runRecord.final.receipt);
    }

    const rules = rulesForDate(dateKey);
    const maze = generateMaze(dateKey, rules);
    let styleScore = 0;
    if (rules.LOADOUT_ENABLED) {
      if (!Array.isArray(body.actions) || !runRecord.runner || timeMs > MAX_LOADOUT_TIME_MS)
        return apiError(400, LOCAL_API_TEXT.invalidLog);
      const replay = createRun(maze, rules, runRecord.runner);
      const actions: RunAction[] = body.actions.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.timeMs !== 'number') return [];
        if ('ability' in entry) {
          return entry.ability === 'skill' ||
            entry.ability === 'flare' ||
            entry.ability === 'flash'
            ? [{ ability: entry.ability, timeMs: entry.timeMs }]
            : [];
        }
        const dir = DIRECTIONS.find((d) => d === entry.direction);
        return dir ? [{ direction: dir, timeMs: entry.timeMs }] : [];
      });
      if (!replayActions(replay, actions))
        return apiError(400, LOCAL_API_TEXT.invalidLog);
      advanceRun(replay, timeMs);
      if (
        replay.status !== outcome ||
        replay.timeMs !== timeMs ||
        replay.moves.length !== steps ||
        replay.relics !== relics ||
        (outcome === 'caught' && !sameCoord(replay.player, { x, y }))
      )
        return apiError(400, LOCAL_API_TEXT.mismatchResult);
      styleScore = replay.kit?.styleScore ?? 0;
    }

    const isFirstRun = runRecord.mode === 'first';
    const escaped = outcome === 'escaped';
    const score = scoreRun(
      outcome,
      relics,
      timeMs,
      runRecord.mode,
      rules,
      styleScore
    );
    if (isFirstRun) {
      day.attempts++;
      if (escaped) day.escapes++;
      day.firstRunOutcome = outcome;
      if (escaped && !store.wins.includes(dateKey)) store.wins.push(dateKey);
    }
    const isNewBest = escaped && score > day.bestScore;
    if (isNewBest) {
      day.bestScore = score;
      day.leaderboard = [
        ...day.leaderboard.filter((e) => e.username !== store.username),
        { username: store.username, score, timeMs, relics },
      ]
        .sort((a, b) => b.score - a.score)
        .slice(0, rules.LEADERBOARD_LIMIT);
    }
    const dailyResp = buildDaily(store, today);
    store.bestStreak = Math.max(store.bestStreak, dailyResp.user.streak);
    const common = {
      isFirstRun,
      dailyStats: { attempts: day.attempts, escapes: day.escapes },
      leaderboard: day.leaderboard,
      user: {
        ...dailyResp.user,
        bestScoreToday: day.bestScore,
        bestStreak: store.bestStreak,
      },
    };
    const receipt: FinishResponse = escaped
      ? {
          ...common,
          outcome: 'escaped',
          score,
          isNewBest,
          rank: Math.max(
            1,
            day.leaderboard.findIndex((e) => e.username === store.username) + 1
          ),
        }
      : {
          ...common,
          outcome: 'caught',
          score: 0,
        };
    runRecord.final = { fingerprint, receipt };
    saveStore(store);
    return jsonResponse(receipt);
  }

  return apiError(404, LOCAL_API_TEXT.notFound);
}

type UuidV4 = `${string}-${string}-${string}-${string}-${string}`;

function fallbackUuid(): UuidV4 {
  const bytes = new Uint8Array(16);
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

function makeUuid(): UuidV4 {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return fallbackUuid();
}

if (
  typeof crypto !== 'undefined' &&
  typeof crypto.randomUUID !== 'function'
) {
  try {
    Object.defineProperty(crypto, 'randomUUID', {
      value: fallbackUuid,
      configurable: true,
    });
  } catch {
    // Non-configurable crypto implementations leave randomUUID undefined.
  }
}

const nativeFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (rawUrl.startsWith('data:')) {
    return handleDataUri(rawUrl);
  }
  const parsed = new URL(
    rawUrl,
    window.location.href.startsWith('file:')
      ? 'http://localhost/'
      : window.location.href
  );
  if (parsed.pathname.startsWith('/api')) {
    return handleApi(parsed, (init?.method ?? 'GET').toUpperCase(), init);
  }
  return nativeFetch(input, init);
};
