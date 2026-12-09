import { rulesForDate, SECOND_MS, type Rules } from './constants.ts';
import type { Outcome, TimelineEvent } from './engine.ts';
import type { RunMode } from './types.ts';

export type DailyGrade = 'S+' | 'S' | 'A' | 'B' | 'C';

export type DailyStars = Readonly<{
  survived: boolean;
  allRelics: boolean;
  outplay: boolean;
  count: number;
}>;

export function relicValue(count: number, rules: Rules): number {
  if (count <= 0) return 0;
  return rules.RELIC_SCORE + (count - 1) * rules.ESCALATING_RELIC_STEP;
}

export function scoreRun(
  outcome: Outcome,
  relics: number,
  timeMs: number,
  mode: RunMode,
  rules: Rules,
  styleScore = 0
): number {
  if (outcome === 'caught') return 0;
  const relicPoints =
    relics * rules.RELIC_SCORE +
    ((relics * Math.max(0, relics - 1)) / 2) * rules.ESCALATING_RELIC_STEP;
  return (
    rules.BASE_SCORE +
    relicPoints +
    styleScore +
    Math.max(
      0,
      rules.MAX_SPEED_SCORE - Math.floor(timeMs / rules.SPEED_SCORE_STEP_MS)
    ) +
    (mode === 'first' ? rules.FIRST_RUN_BONUS : 0)
  );
}

export function gradeRun(
  outcome: Outcome,
  score: number,
  relics: number,
  totalRelics: number
): DailyGrade | null {
  if (outcome !== 'escaped') return null;
  if (score >= 3300 || (relics >= totalRelics && score >= 3050)) return 'S+';
  if (score >= 2850) return 'S';
  if (score >= 2350) return 'A';
  if (score >= 1900) return 'B';
  return 'C';
}

export function nextGradeGap(
  grade: DailyGrade | null,
  score: number
): { next: DailyGrade; points: number } | null {
  if (!grade || grade === 'S+') return null;
  const targets: Record<Exclude<DailyGrade, 'S+'>, { next: DailyGrade; min: number }> = {
    C: { next: 'B', min: 1900 },
    B: { next: 'A', min: 2350 },
    A: { next: 'S', min: 2850 },
    S: { next: 'S+', min: 3300 },
  };
  const target = targets[grade];
  return { next: target.next, points: Math.max(1, target.min - score) };
}

export function evaluateStars(
  outcome: Outcome,
  relics: number,
  totalRelics: number,
  styleScore: number,
  maxCombo: number
): DailyStars {
  const survived = outcome === 'escaped';
  const allRelics = survived && relics >= totalRelics;
  const outplay = survived && (styleScore >= 240 || maxCombo >= 3);
  return {
    survived,
    allRelics,
    outplay,
    count: Number(survived) + Number(allRelics) + Number(outplay),
  };
}

export const formatSeconds = (timeMs: number) =>
  (timeMs / SECOND_MS).toFixed(1) + 's';
export const formatScore = (score: number) =>
  new Intl.NumberFormat('en-US').format(score);
export const outcomeLabel = (outcome: Outcome) =>
  outcome === 'escaped' ? 'ESCAPED' : 'CAUGHT IN THE DARK';

const SYMBOLS: Readonly<Record<TimelineEvent, string>> = {
  step: '⬛',
  relic: '🟨',
  flare: '🟦',
  stun: '⚡',
  mud: '🟪',
  escaped: '🟩',
  caught: '💀',
};

export function encodeTimeline(timeline: readonly TimelineEvent[]): string {
  return timeline
    .map((event, index) =>
      event === 'step' && timeline[index - 1] === 'step' ? '' : SYMBOLS[event]
    )
    .join('');
}

export type ShareResult = Readonly<{
  dateKey: string;
  outcome: Outcome;
  timeMs: number;
  relics: number;
  streak: number;
  mode: RunMode;
  score: number;
  timeline: readonly TimelineEvent[];
  grade?: DailyGrade | null;
  styleScore?: number;
  stars?: number;
}>;

export function shareResult(result: ShareResult): string {
  const mode = { first: 'First Run', replay: 'Replay', practice: 'Practice' }[
    result.mode
  ];
  const { RELIC_COUNT } = rulesForDate(result.dateKey);
  const rankTag = result.grade ? ` [${result.grade} RANK]` : '';
  const styleTag =
    result.styleScore && result.styleScore > 0
      ? ` | ⚡ +${result.styleScore}`
      : '';
  const starTag =
    result.stars && result.stars > 0 ? ` · ${'⭐'.repeat(result.stars)}` : '';
  return [
    `🌑 PITCH BLACK RUN — ${result.dateKey}${rankTag}`,
    `${result.outcome === 'escaped' ? '🏃' : '💀'} ${outcomeLabel(result.outcome)} in ${formatSeconds(result.timeMs)} | 💎 ${result.relics}/${RELIC_COUNT}${styleTag} | 🔥 Streak: ${result.streak}`,
    encodeTimeline(result.timeline),
    `Score: ${formatScore(result.score)} (${mode})${starTag}`,
  ].join('\n');
}
