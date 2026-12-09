import type { MouseEventHandler, ReactNode } from 'react';
import type { DailyResponse } from '../../shared/api.ts';
import { rulesForDate } from '../../shared/constants.ts';
import { ACTOR_ROW, castName, type Runner } from '../cast.ts';
import { escapeRate } from '../game-api.ts';
import type { DailyMastery } from '../hooks/useGame.ts';
import { ENTRANCE_TEXT } from '../locale.ts';
import { Icon } from './Icon.tsx';

type Props = {
  daily: DailyResponse;
  runner?: Runner;
  mastery?: DailyMastery;
  onEnter: MouseEventHandler<HTMLButtonElement>;
  onGuide?: () => void;
  sound?: ReactNode;
  loadout?: ReactNode;
};

export function RunnerSprite({ runner }: { runner: Runner }) {
  return (
    <span
      aria-hidden="true"
      className="runner-sprite"
      style={{
        backgroundPositionY: `calc(-${ACTOR_ROW[runner] * 24} * var(--pixel))`,
      }}
    />
  );
}

export function Entrance({
  daily,
  runner,
  mastery,
  onEnter,
  onGuide,
  sound,
  loadout,
}: Props) {
  const rules = rulesForDate(daily.dateKey);
  const goal = rules.EXIT_RELIC_GOAL;
  return (
    <section
      className="cabinet entrance"
      aria-label={ENTRANCE_TEXT.ariaChallenge}
    >
      <header className="cabinet-strip">
        <span className="strip-label">
          <Icon name="map" /> {ENTRANCE_TEXT.dailyMaze}
        </span>
        <div className="strip-end">
          {mastery && mastery.count > 0 && (
            <span
              className="mastery-pill"
              aria-label={ENTRANCE_TEXT.starsAria(mastery.count)}
            >
              {'★'.repeat(mastery.count)}
              {'☆'.repeat(3 - mastery.count)}
            </span>
          )}
          <time dateTime={daily.dateKey}>{daily.dateKey} UTC</time>
          {sound}
        </div>
      </header>
      <div className="cover">
        <div className="cover-copy">
          <h1 className="wordmark">
            <span>{ENTRANCE_TEXT.wordA}</span>{' '}
            <span>{ENTRANCE_TEXT.wordB}</span> <em>{ENTRANCE_TEXT.wordC}</em>
          </h1>
          <p className="tagline">
            {goal > 0
              ? ENTRANCE_TEXT.taglineGoal(goal, rules.MONSTER_SPAWN_STEP)
              : ENTRANCE_TEXT.taglineLegacy(rules.MONSTER_SPAWN_STEP)}
          </p>
          {goal > 0 && (
            <ul className="how-to-strip" aria-label={ENTRANCE_TEXT.rulesAria}>
              <li>
                <b>{ENTRANCE_TEXT.rule1Title(rules.MONSTER_SPAWN_STEP)}</b>{' '}
                {ENTRANCE_TEXT.rule1Desc}
              </li>
              <li>
                <b>{ENTRANCE_TEXT.rule2Title(goal)}</b>{' '}
                {ENTRANCE_TEXT.rule2Desc}
              </li>
              <li>
                <b>{ENTRANCE_TEXT.rule3Title}</b> <kbd>Space</kbd>{' '}
                {ENTRANCE_TEXT.rule3Skill} · <kbd>Q</kbd>{' '}
                {ENTRANCE_TEXT.rule3Flare} · <kbd>E</kbd>{' '}
                {ENTRANCE_TEXT.rule3Flash}
              </li>
            </ul>
          )}
          <div className="cover-actions">
            <button
              type="button"
              className="nes-btn is-success primary enter-button"
              onClick={onEnter}
            >
              {ENTRANCE_TEXT.enterBtn} <Icon name="right" />
            </button>
            {onGuide && (
              <button
                type="button"
                className="nes-btn quiet guide-button"
                onClick={onGuide}
              >
                {ENTRANCE_TEXT.guideBtn}
              </button>
            )}
          </div>
        </div>
        <div className="cover-picture" aria-hidden="true">
          <div className="cover-scene">
            <div className="cover-runner">
              <RunnerSprite runner={runner ?? 'knight'} />
            </div>
          </div>
          {runner && (
            <span className="cast-caption">
              {ENTRANCE_TEXT.runnerCaption} <b>{castName(runner)}</b>
            </span>
          )}
        </div>
      </div>
      {loadout}
      <footer className="cover-footer">
        <div className="daily-record">
          <span className="map-stamp">
            <Icon name="calendar" />
          </span>
          <span aria-live="polite">{escapeRate(daily.dailyStats)}</span>
        </div>
        <div className="cover-footer-end">
          {sound && (
            <span className="input-legend">
              {ENTRANCE_TEXT.inputA} <i>·</i> {ENTRANCE_TEXT.inputB}
            </span>
          )}
          <small className="credits-note" title={ENTRANCE_TEXT.creditsTitle}>
            {ENTRANCE_TEXT.creditsText}
          </small>
        </div>
      </footer>
    </section>
  );
}
