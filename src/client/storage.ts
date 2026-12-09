import type { DailyStars } from '../shared/share.ts';
import type { SessionSnapshot } from './session.ts';

export type RelicBest = Readonly<{ steps: number; timeMs: number }>;

export type DailyMastery = DailyStars &
  Readonly<{
    bestScore: number;
    runs: number;
    bestByRelics?: Readonly<Record<string, RelicBest>>;
  }>;

export const EMPTY_MASTERY: DailyMastery = {
  survived: false,
  allRelics: false,
  outplay: false,
  count: 0,
  bestScore: 0,
  runs: 0,
  bestByRelics: {},
};

const sessionKey = (postId?: string) => `pbr:session:${postId ?? 'expanded'}`;
const masteryKey = (dateKey: string) => `pbr:mastery:${dateKey}`;
const reducedMotionKey = 'pbr:prefs:reducedMotion';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadSessionSnapshot(postId?: string): SessionSnapshot | null {
  try {
    const raw = sessionStorage.getItem(sessionKey(postId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSessionSnapshot(
  postId: string | undefined,
  snapshot: SessionSnapshot
) {
  try {
    sessionStorage.setItem(sessionKey(postId), JSON.stringify(snapshot));
  } catch {
    // The active game can continue when browser storage is unavailable.
  }
}

export function clearSessionSnapshot(postId?: string) {
  try {
    sessionStorage.removeItem(sessionKey(postId));
  } catch {
    // Ignore storage limits in restricted embedded browsers.
  }
}

export function loadMastery(dateKey: string): DailyMastery {
  try {
    const raw = localStorage.getItem(masteryKey(dateKey));
    if (!raw) return EMPTY_MASTERY;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return EMPTY_MASTERY;
    const survived = Boolean(parsed.survived);
    const allRelics = Boolean(parsed.allRelics);
    const outplay = Boolean(parsed.outplay);
    const bestScore =
      typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore)
        ? parsed.bestScore
        : 0;
    const runs =
      typeof parsed.runs === 'number' && Number.isFinite(parsed.runs)
        ? parsed.runs
        : 0;
    const bestByRelics: Record<string, RelicBest> = {};
    if (isRecord(parsed.bestByRelics)) {
      for (const [k, entry] of Object.entries(parsed.bestByRelics)) {
        if (
          isRecord(entry) &&
          typeof entry.steps === 'number' &&
          Number.isFinite(entry.steps) &&
          typeof entry.timeMs === 'number' &&
          Number.isFinite(entry.timeMs)
        ) {
          bestByRelics[k] = { steps: entry.steps, timeMs: entry.timeMs };
        }
      }
    }
    return {
      survived,
      allRelics,
      outplay,
      count: Number(survived) + Number(allRelics) + Number(outplay),
      bestScore,
      runs,
      bestByRelics,
    };
  } catch {
    return EMPTY_MASTERY;
  }
}

export function saveMastery(dateKey: string, value: DailyMastery) {
  try {
    localStorage.setItem(masteryKey(dateKey), JSON.stringify(value));
  } catch {
    // Ignore storage limits in restricted embedded browsers.
  }
}

export function loadReducedMotion(): boolean {
  try {
    return localStorage.getItem(reducedMotionKey) === '1';
  } catch {
    return false;
  }
}

export function saveReducedMotion(enabled: boolean) {
  try {
    localStorage.setItem(reducedMotionKey, enabled ? '1' : '0');
  } catch {
    // Ignore storage limits in restricted embedded browsers.
  }
}
