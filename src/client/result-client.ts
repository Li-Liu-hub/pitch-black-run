import type {
  DailyResponse,
  FinishResponse,
  StartResponse,
} from '../shared/api.ts';
import type { Run } from '../shared/engine.ts';
import { evaluateStars, gradeRun, scoreRun } from '../shared/share.ts';
import { RESULT_TEXT } from './locale.ts';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export function resultDetails(
  run: Run,
  daily: DailyResponse,
  start: StartResponse | null,
  receipt: FinishResponse | null,
  status: SaveStatus
) {
  if (run.status !== 'caught' && run.status !== 'escaped') return null;
  const practice = start?.mode === 'practice' || daily.user.username === null;
  const mode = receipt ? (receipt.isFirstRun ? 'first' : 'replay') : 'practice';
  const streak = receipt?.user.streak ?? 0;
  const styleScore = run.kit?.styleScore ?? 0;
  const maxCombo = run.kit?.maxCombo ?? 0;
  const score =
    receipt?.score ??
    scoreRun(run.status, run.relics, run.timeMs, mode, run.rules, styleScore);
  const grade = run.rules.CHASE_REBALANCE
    ? gradeRun(run.status, score, run.relics, run.maze.totalRelics)
    : null;
  const stars = run.rules.CHASE_REBALANCE
    ? evaluateStars(
        run.status,
        run.relics,
        run.maze.totalRelics,
        styleScore,
        maxCombo
      )
    : null;
  const statusText =
    receipt?.outcome === 'escaped'
      ? receipt.isNewBest
        ? RESULT_TEXT.statusNewBest(receipt.rank)
        : RESULT_TEXT.statusSavedRank(receipt.rank)
      : receipt
        ? receipt.isFirstRun
          ? RESULT_TEXT.statusFirstSaved
          : RESULT_TEXT.statusReplaySaved
        : practice
          ? RESULT_TEXT.statusPractice
          : status === 'failed'
            ? RESULT_TEXT.statusFailed
            : RESULT_TEXT.statusSaving;
  const canCopy = Boolean(receipt || practice || status === 'failed');
  return {
    score,
    grade,
    stars,
    styleScore,
    maxCombo,
    streak,
    statusText,
    canCopy,
    outcome: run.status,
    board: receipt?.leaderboard ?? daily.leaderboard,
    text: RESULT_TEXT.formatShare({
      dateKey: run.maze.dateKey,
      outcome: run.status,
      timeMs: run.timeMs,
      relics: run.relics,
      score,
      streak,
      mode,
      timeline: run.timeline,
      ...(grade ? { grade } : {}),
      ...(styleScore > 0 ? { styleScore } : {}),
      ...(stars && stars.count > 0 ? { stars: stars.count } : {}),
    }),
  };
}

export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, 'writeText'> | undefined,
  fallback: (text: string) => boolean
): Promise<boolean> {
  try {
    if (clipboard) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Embedded web views may restrict the Clipboard API.
  }
  try {
    return fallback(text);
  } catch {
    return false;
  }
}

export function copyUsingSelection(text: string) {
  const previous = document.activeElement;
  const node = document.createElement('textarea');
  node.value = text;
  node.setAttribute('readonly', '');
  node.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0;';
  document.body.append(node);
  try {
    node.focus();
    node.select();
    node.setSelectionRange(0, node.value.length);
    return document.execCommand('copy');
  } finally {
    node.remove();
    if (previous instanceof HTMLElement)
      previous.focus({ preventScroll: true });
  }
}
