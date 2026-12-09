import { context, showToast } from '@devvit/web/client';
import { useMemo, useState } from 'react';
import { isWalkable } from '../../shared/arsenal.ts';
import { coordKey, searchPaths } from '../../shared/maze.ts';
import {
  formatScore,
  formatSeconds,
  nextGradeGap,
} from '../../shared/share.ts';
import type { DailyMastery, GameState } from '../hooks/useGame.ts';
import { RESULT_TEXT } from '../locale.ts';
import { Icon } from './Icon.tsx';
import { MazeMinimap } from './MazeMinimap.tsx';
import {
  copyText,
  copyUsingSelection,
  resultDetails,
} from '../result-client.ts';

type Props = {
  state: GameState;
  mastery: DailyMastery;
  replay: () => void;
  changeRunner?: () => void;
  retry: () => void;
};

export function Results({
  state,
  mastery,
  replay,
  changeRunner,
  retry,
}: Props) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>(
    'idle'
  );
  const { run, daily, start, receipt, saveStatus } = state;

  const stepsToExit = useMemo(() => {
    if (!run || run.status !== 'caught') return null;
    return (
      searchPaths(
        run.player,
        (cell) => isWalkable(run, cell),
        run.maze.exit
      ).distances.get(coordKey(run.maze.exit)) ?? null
    );
  }, [run]);

  if (!run || !daily) return null;
  const details = resultDetails(run, daily, start, receipt, saveStatus);
  if (!details) return null;
  const {
    outcome,
    statusText,
    text,
    board,
    score,
    grade,
    styleScore,
    maxCombo,
    streak,
    canCopy,
  } = details;
  const remainingRelics = Math.max(0, run.maze.totalRelics - run.relics);
  const gap = nextGradeGap(grade, score);
  const needRelics = Math.max(0, run.rules.EXIT_RELIC_GOAL - run.relics);

  const hookLine =
    outcome === 'caught'
      ? needRelics > 0
        ? RESULT_TEXT.hookSealed(needRelics)
        : stepsToExit !== null && stepsToExit <= 6
          ? RESULT_TEXT.hookHeartbreaker(stepsToExit)
          : stepsToExit !== null
            ? RESULT_TEXT.hookCaught(stepsToExit, run.relics, run.maze.totalRelics)
            : RESULT_TEXT.hookDark
      : grade === 'S+'
        ? RESULT_TEXT.hookSPlus(maxCombo)
        : gap
          ? RESULT_TEXT.hookGap(formatScore(gap.points), gap.next, remainingRelics)
          : remainingRelics === 0
            ? RESULT_TEXT.hookFullClear(run.maze.totalRelics)
            : RESULT_TEXT.hookMoreRelics(remainingRelics);

  async function copy() {
    const copied = await copyText(
      text,
      navigator.clipboard,
      copyUsingSelection
    );
    setCopyState(copied ? 'copied' : 'manual');
    if (copied && context)
      showToast({ text: RESULT_TEXT.copiedToast, appearance: 'success' });
  }

  return (
    <section
      className="result-overlay"
      aria-label={RESULT_TEXT.overlayAria}
    >
      <div className="nes-container is-dark result-panel">
        <section className="result-summary">
          <div className="result-top">
            <div>
              <p className="eyebrow">
                {RESULT_TEXT.runNumber(daily.dateKey, Math.max(1, mastery.runs))}
              </p>
              <h1 className="result-heading" data-outcome={outcome}>
                {RESULT_TEXT.outcomeTitle(outcome)}
              </h1>
            </div>
            {grade && (
              <div
                className="grade-stamp pixel"
                data-grade={grade}
                aria-label={RESULT_TEXT.rankAria(grade)}
              >
                {grade}
              </div>
            )}
          </div>
          <p className="result-hook">{hookLine}</p>
          {run.rules.TACTICAL_REDESIGN > 0 && (
            <p className="debrief-note">
              {RESULT_TEXT.redesignDebrief({
                burnedMud: Boolean(run.kit?.burnedMud),
                drilledWall: Boolean(run.kit?.drilledWall),
                hunterBogged: Boolean(run.kit?.hunterBogged),
                usedBash: Boolean(run.kit?.usedBash),
                usedFlash: Boolean(run.kit?.usedFlash),
                escaped: outcome === 'escaped',
              })}
            </p>
          )}
          {outcome === 'escaped' &&
            mastery.bestByRelics?.[String(run.relics)] && (
              <p className="muted-text result-compare">
                {RESULT_TEXT.bestAtRelics(
                  run.relics,
                  mastery.bestByRelics[String(run.relics)]!.steps,
                  formatSeconds(
                    mastery.bestByRelics[String(run.relics)]!.timeMs
                  )
                )}
              </p>
            )}
          <div className="result-facts">
            <div>
              <strong>{formatScore(score)}</strong>
              <span>
                {RESULT_TEXT.scoreLabel}
                {styleScore > 0 && outcome === 'escaped'
                  ? ` (+${styleScore})`
                  : ''}
              </span>
            </div>
            <div>
              <strong>{formatSeconds(run.timeMs)}</strong>
              <span>{RESULT_TEXT.timeLabel}</span>
            </div>
            {run.rules.TACTICAL_REDESIGN > 0 && (
              <div>
                <strong>{run.moves.length}</strong>
                <span>{RESULT_TEXT.stepsLabel}</span>
              </div>
            )}
            <div>
              <strong>
                {run.relics}/{run.maze.totalRelics}
              </strong>
              <span>{RESULT_TEXT.relicsLabel}</span>
            </div>
            <div>
              <strong>
                {maxCombo >= 2 ? `×${maxCombo}` : String(streak)}
              </strong>
              <span>
                {maxCombo >= 2
                  ? RESULT_TEXT.maxComboLabel
                  : RESULT_TEXT.streakLabel}
              </span>
            </div>
          </div>
          {run.rules.CHASE_REBALANCE > 0 && (
            <div className="mastery-row" aria-label={RESULT_TEXT.starsAria}>
              <span data-earned={mastery.survived}>
                {mastery.survived ? '★' : '☆'} {RESULT_TEXT.starEscape}
              </span>
              <span data-earned={mastery.allRelics}>
                {mastery.allRelics ? '★' : '☆'} {RESULT_TEXT.starAllRelics}
              </span>
              <span data-earned={mastery.outplay}>
                {mastery.outplay ? '★' : '☆'} {RESULT_TEXT.starOutplay}
              </span>
            </div>
          )}
          <p className="muted-text result-state" role="status">
            {statusText}
          </p>
          {saveStatus === 'failed' && !receipt && (
            <button className="nes-btn quiet" onClick={retry}>
              {RESULT_TEXT.retrySave}
            </button>
          )}
        </section>
        <section className="result-right">
          <div className="result-reveal">
            <div className="reveal-head">
              <h2>{RESULT_TEXT.revealHeading}</h2>
            </div>
            <div className="reveal-frame">
              <MazeMinimap
                run={run}
                revealAll
                label={RESULT_TEXT.minimapAria}
              />
              <div className="reveal-legend" aria-hidden="true">
                <span>
                  <i style={{ background: '#93c5fd' }} />{' '}
                  {RESULT_TEXT.legendTrail}
                </span>
                <span>
                  <i style={{ background: '#f59e0b' }} />{' '}
                  {RESULT_TEXT.legendRelic}
                </span>
                <span>
                  <i style={{ background: '#10b981' }} />{' '}
                  {RESULT_TEXT.legendExit}
                </span>
                <span>
                  <i style={{ background: '#ff2a4b' }} />{' '}
                  {RESULT_TEXT.legendHunter}
                </span>
              </div>
            </div>
          </div>
          <div className="result-board">
            <h2>
              <Icon name="board" /> {RESULT_TEXT.boardHeading}
            </h2>
            {board.length ? (
              <ol aria-label={RESULT_TEXT.boardAria}>
                {board.map((row, index) => (
                  <li key={`${index}-${row.username}`}>
                    <span>{index + 1}</span>
                    <b title={row.username}>{row.username}</b>
                    <strong>{formatScore(row.score)}</strong>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted-text">{RESULT_TEXT.boardEmpty}</p>
            )}
          </div>
        </section>
        <div className="result-actions">
          <button className="nes-btn is-success primary" onClick={replay}>
            {RESULT_TEXT.playAgain} <kbd className="key-hint">R</kbd>{' '}
            <Icon name="replay" />
          </button>
          {changeRunner && (
            <button className="nes-btn quiet" onClick={changeRunner}>
              {RESULT_TEXT.switchRunner}
            </button>
          )}
          <button
            className="nes-btn quiet copy-button"
            onClick={() => {
              void copy();
            }}
            disabled={!canCopy}
          >
            <Icon name="copy" /> {RESULT_TEXT.copyBtn}
          </button>
        </div>
        <div className="share-feedback" aria-live="polite">
          {copyState === 'copied' && (
            <p className="copy-confirmation">{RESULT_TEXT.copiedBanner}</p>
          )}
          {copyState === 'manual' && (
            <label className="manual-share">
              {RESULT_TEXT.manualCopyHint}
              <textarea
                aria-label={RESULT_TEXT.manualCopyAria}
                value={text}
                rows={4}
                readOnly
              />
            </label>
          )}
        </div>
      </div>
    </section>
  );
}
