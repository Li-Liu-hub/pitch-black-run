import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_RULES } from '../src/shared/constants.ts';
import {
  encodeTimeline,
  evaluateStars,
  gradeRun,
  nextGradeGap,
  scoreRun,
  shareResult,
} from '../src/shared/share.ts';

test('score uses exact bonus and speed floor boundaries', () => {
  assert.equal(scoreRun('escaped', 3, 28400, 'first', DEFAULT_RULES), 1966);
  assert.equal(scoreRun('escaped', 3, 28400, 'replay', DEFAULT_RULES), 1766);
  assert.equal(scoreRun('escaped', 5, 0, 'first', DEFAULT_RULES), 2550);
  assert.equal(scoreRun('caught', 5, 0, 'first', DEFAULT_RULES), 0);
  assert.deepEqual(
    [59900, 60000, 120000].map((time) =>
      scoreRun('escaped', 0, time, 'replay', DEFAULT_RULES)
    ),
    [1001, 1000, 1000]
  );
});

test('the card uses real event order, collapses adjacent steps and contains no coordinates', () => {
  assert.equal(
    encodeTimeline(['step', 'step', 'relic', 'step', 'mud', 'caught']),
    '⬛🟨⬛🟪💀'
  );
  assert.equal(
    shareResult({
      dateKey: '2026-12-01',
      outcome: 'escaped',
      timeMs: 28400,
      relics: 3,
      streak: 3,
      mode: 'first',
      score: 1966,
      timeline: [
        'step',
        'relic',
        'step',
        'flare',
        'step',
        'relic',
        'step',
        'stun',
        'step',
        'relic',
        'step',
        'escaped',
      ],
    }),
    [
      '🌑 PITCH BLACK RUN — 2026-12-01',
      '🏃 ESCAPED in 28.4s | 💎 3/5 | 🔥 Streak: 3',
      '⬛🟨⬛🟦⬛🟨⬛⚡⬛🟨⬛🟩',
      'Score: 1,966 (First Run)',
    ].join('\n')
  );
});


test('grades, gaps, and 3-star mastery reward full-clear and high-skill runs', () => {
  assert.equal(gradeRun('caught', 0, 5, 5), null);
  assert.equal(gradeRun('escaped', 1750, 2, 5), 'C');
  assert.equal(gradeRun('escaped', 2050, 2, 5), 'B');
  assert.equal(gradeRun('escaped', 2450, 3, 5), 'A');
  assert.equal(gradeRun('escaped', 2950, 4, 5), 'S');
  assert.equal(gradeRun('escaped', 3100, 5, 5), 'S+');
  assert.deepEqual(nextGradeGap('A', 2700), { next: 'S', points: 150 });
  assert.equal(nextGradeGap('S+', 3400), null);
  assert.deepEqual(evaluateStars('escaped', 5, 5, 300, 4), {
    survived: true,
    allRelics: true,
    outplay: true,
    count: 3,
  });
  const card = shareResult({
    dateKey: '2026-12-02',
    outcome: 'escaped',
    timeMs: 19400,
    relics: 5,
    streak: 3,
    mode: 'replay',
    score: 3420,
    timeline: ['step', 'relic', 'escaped'],
    grade: 'S+',
    styleScore: 340,
    stars: 3,
  });
  assert.ok(card.includes('[S+ RANK]'));
  assert.ok(card.includes('⚡ +340'));
  assert.ok(card.includes('⭐⭐⭐'));
});
