import { abilityReady, maxSkillCharges } from '../../shared/arsenal.ts';
import { rulesForDate } from '../../shared/constants.ts';
import type { Run } from '../../shared/engine.ts';
import {
  dailyBoon,
  RUNNERS,
  type Ability,
  type Cast,
  type Runner,
} from '../../shared/loadout.ts';
import {
  LOADOUT_TEXT,
  localizedBoon,
  localizedHunter,
  localizedRunner,
} from '../locale.ts';
import { RunnerSprite } from './Entrance.tsx';

export function LoadoutPicker({
  cast,
  dateKey,
  select,
}: {
  cast: Cast;
  dateKey?: string;
  select: (runner: Runner) => void;
}) {
  const runner = localizedRunner(cast.runner);
  const hunter = localizedHunter(cast.hunter);
  const redesign = dateKey ? rulesForDate(dateKey).TACTICAL_REDESIGN > 0 : false;
  const boon =
    dateKey && !redesign ? localizedBoon(dailyBoon(dateKey)) : null;
  return (
    <section
      className="loadout-picker"
      aria-label={LOADOUT_TEXT.chooseRunnerAria}
    >
      <div
        className="loadout-options"
        role="group"
        aria-label={LOADOUT_TEXT.runnersAria}
      >
        {RUNNERS.map((name) => {
          const kit = localizedRunner(name);
          return (
            <button
              type="button"
              key={name}
              aria-pressed={cast.runner === name}
              className="nes-btn quiet loadout-option"
              onClick={() => select(name)}
            >
              <span className="loadout-portrait">
                <RunnerSprite runner={name} />
              </span>
              <span>{kit.name}</span>
              <small className="loadout-tag">{kit.tag}</small>
            </button>
          );
        })}
      </div>
      <div className="loadout-tips" aria-live="polite">
        <p>
          <b>{runner.skill}</b> {runner.description}{' '}
          <span>{runner.passive}</span>
        </p>
        <p>
          <b>
            {hunter.name} · {hunter.skill}
          </b>{' '}
          {hunter.tell}
        </p>
        {boon && (
          <p className="boon-tip">
            <b>
              {LOADOUT_TEXT.azureLabel} · {boon.name}
            </b>{' '}
            — {boon.description}
          </p>
        )}
      </div>
    </section>
  );
}

export function AbilityBar({
  run,
  use,
  urgent = false,
}: {
  run: Run;
  use: (ability: Ability) => void;
  urgent?: boolean;
}) {
  const kit = run.kit;
  if (!kit) return null;
  const redesign = run.rules.TACTICAL_REDESIGN > 0;
  const runner = localizedRunner(kit.cast.runner);
  const maxCharges = maxSkillCharges(run);
  const skillExecReady = abilityReady(run, 'skill');
  const flareExecReady = abilityReady(run, 'flare');
  const flashExecReady = abilityReady(run, 'flash');
  const skillClickable = redesign
    ? kit.charges > 0 && run.timeMs >= kit.skillReadyAt
    : skillExecReady;
  const flashClickable = redesign ? kit.flash : flashExecReady;
  const skillReadyTag =
    redesign && skillExecReady
      ? kit.cast.runner === 'knight'
        ? ` · ${LOADOUT_TEXT.readyTagBash}`
        : ` · ${LOADOUT_TEXT.readyTagDrill}`
      : '';
  const flashReadyTag =
    redesign && flashExecReady ? ` · ${LOADOUT_TEXT.readyTagFlash}` : '';
  const rechargeSec =
    !redesign &&
    run.rules.ACTION_OVERHAUL > 0 &&
    kit.charges < maxCharges &&
    kit.rechargeAt > run.timeMs
      ? Math.max(1, Math.ceil((kit.rechargeAt - run.timeMs) / 1000))
      : null;
  return (
    <div
      className="abilities"
      role="group"
      aria-label={LOADOUT_TEXT.abilitiesAria}
    >
      <button
        type="button"
        className="nes-btn is-success primary ability-button"
        data-kind="skill"
        data-ready={skillExecReady}
        data-urgent={urgent && skillExecReady}
        aria-label={LOADOUT_TEXT.skillAria(
          runner.skill,
          kit.charges,
          maxCharges
        )}
        disabled={!skillClickable}
        title={runner.description}
        onClick={() => use('skill')}
      >
        <strong>{runner.skill}</strong>
        <span>
          <kbd>{LOADOUT_TEXT.spaceKey}</kbd>·{kit.charges}/{maxCharges}
          {skillReadyTag}
          {rechargeSec !== null ? ` (${rechargeSec}s)` : ''}
        </span>
      </button>
      <button
        type="button"
        className="nes-btn quiet ability-button"
        data-kind="flare"
        data-ready={flareExecReady}
        aria-label={
          kit.flare ? LOADOUT_TEXT.flareReadyAria : LOADOUT_TEXT.flareEmptyAria
        }
        disabled={!flareExecReady}
        title={LOADOUT_TEXT.flareTitle}
        onClick={() => use('flare')}
      >
        <strong>{LOADOUT_TEXT.flareName}</strong>
        <span>
          <kbd>Q</kbd>·{kit.flare ? '1' : '0'}
        </span>
      </button>
      <button
        type="button"
        className="nes-btn quiet ability-button"
        data-kind="flash"
        data-ready={flashExecReady}
        data-urgent={urgent && flashExecReady}
        aria-label={
          kit.flash ? LOADOUT_TEXT.flashReadyAria : LOADOUT_TEXT.flashEmptyAria
        }
        disabled={!flashClickable}
        title={LOADOUT_TEXT.flashTitle}
        onClick={() => use('flash')}
      >
        <strong>{LOADOUT_TEXT.flashName}</strong>
        <span>
          <kbd>E</kbd>·{kit.flash ? '1' : '0'}
          {flashReadyTag}
        </span>
      </button>
    </div>
  );
}
