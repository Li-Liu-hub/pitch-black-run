import './index.css';

import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { formatSeconds } from '../shared/share.ts';
import { moveDelay } from '../shared/arsenal.ts';
import type { Ability } from '../shared/loadout.ts';
import type { Direction } from '../shared/types.ts';
import { isEditing } from './input.ts';
import { loadReducedMotion, saveReducedMotion } from './storage.ts';
import { castName } from './cast.ts';
import { GAME_TEXT, localizedHunter, localizedRunner } from './locale.ts';
import { Entrance, RunnerSprite } from './components/Entrance.tsx';
import { Icon } from './components/Icon.tsx';
import { MazeCanvas } from './components/MazeCanvas.tsx';
import { AbilityBar, LoadoutPicker } from './components/Loadout.tsx';
import { Results } from './components/Results.tsx';
import { deriveHudState } from './hud-model.ts';
import { useAudio } from './hooks/useAudio.ts';
import { useGame } from './hooks/useGame.ts';
import { useKeyboard } from './hooks/useKeyboard.ts';
import { threat } from './renderer/model.ts';
import type { WallHit } from './renderer/paint.ts';

const pad: readonly Direction[] = ['north', 'west', 'south', 'east'];

export function Game() {
  const { game, state } = useGame();
  const [armed, setArmed] = useState(false);
  const [modalMode, setModalMode] = useState<'none' | 'guide' | 'pause'>(
    'none'
  );
  const pauseOpen = modalMode !== 'none';
  const [reducedMotion, setReducedMotion] = useState(() => loadReducedMotion());
  const [wallHit, setWallHit] = useState<WallHit | null>(null);
  const [abilityHint, setAbilityHint] = useState<string | null>(null);
  const [shownResultRun, setShownResultRun] = useState<typeof state.run>(null);
  const queued = useRef(0);
  const queuedAbility = useRef(0);
  const hintTimer = useRef(0);
  const { run, daily, phase, connection, message, start, cast, paused } = state;
  const danger = run ? threat(run) : null;
  const { muted, toggle, bump } = useAudio(
    run,
    run?.timeMs ?? 0,
    danger?.period ?? null,
    paused
  );
  const showingTitle = phase === 'title' && !armed;
  const playingControls =
    Boolean(run) &&
    !paused &&
    !pauseOpen &&
    !showingTitle &&
    phase !== 'result';

  const move = useCallback(
    (direction: Direction) => {
      if (!playingControls || !run) return;
      window.clearTimeout(queued.current);

      const attempt = (buffer: boolean) => {
        if (game.snapshot().run !== run) return;
        const response = game.move(direction);
        if (response.kind === 'cooldown' && buffer) {
          queued.current = window.setTimeout(
            () => attempt(false),
            response.delay + 3
          );
        } else if (response.kind === 'wall') {
          const at = performance.now();
          setWallHit((previous) =>
            previous?.run === run && at - previous.at < 95
              ? previous
              : { at, direction, run }
          );
          bump();
        }
      };
      attempt(true);
    },
    [bump, game, playingControls, run]
  );

  useEffect(
    () => () => {
      window.clearTimeout(queued.current);
      window.clearTimeout(queuedAbility.current);
      window.clearTimeout(hintTimer.current);
    },
    [playingControls, run]
  );

  // Brief 460ms impact hold when a live run ends so the death flash/zoom or escape burst lands cleanly.
  useEffect(() => {
    if (phase !== 'result' || !run) return;
    if (shownResultRun === run) return;
    const timer = window.setTimeout(() => setShownResultRun(run), 460);
    return () => window.clearTimeout(timer);
  }, [phase, run, shownResultRun]);

  // Allow pressing Enter on the title screen to jump straight into the dungeon.
  useEffect(() => {
    if (!showingTitle || modalMode !== 'none') return;
    const onEnterKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !event.repeat) {
        event.preventDefault();
        setArmed(true);
      }
    };
    window.addEventListener('keydown', onEnterKey);
    return () => window.removeEventListener('keydown', onEnterKey);
  }, [modalMode, showingTitle]);
  const replay = useCallback(() => {
    if (phase === 'result') {
      setModalMode('none');
      game.pause('menu', false);
      setArmed(true);
      game.restart();
    }
  }, [game, phase]);
  const switchRunner = useCallback(() => {
    if (phase === 'result') {
      setModalMode('none');
      game.pause('menu', false);
      setArmed(false);
      game.restart();
    }
  }, [game, phase]);
  const openGuide = useCallback(() => {
    setModalMode('guide');
  }, []);
  const openPause = useCallback(() => {
    if (phase === 'result' || showingTitle) return;
    game.pause('menu', true);
    setModalMode('pause');
  }, [game, phase, showingTitle]);
  const closeModal = useCallback(() => {
    setModalMode('none');
    game.pause('menu', false);
  }, [game]);
  const toggleReducedMotion = useCallback(() => {
    setReducedMotion((current) => {
      const next = !current;
      saveReducedMotion(next);
      return next;
    });
  }, []);
  // Allow closing Guide/Pause (Esc/P) or quick-restarting (R in Pause) even while main controls are disabled.
  useEffect(() => {
    if (modalMode === 'none') return;
    const onModalKey = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.repeat ||
        isEditing(event.target)
      )
        return;
      if (event.key === 'Escape' || event.key.toLowerCase() === 'p') {
        event.preventDefault();
        closeModal();
      } else if (modalMode === 'pause' && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        closeModal();
        setArmed(true);
        game.restart();
      }
    };
    window.addEventListener('keydown', onModalKey);
    return () => window.removeEventListener('keydown', onModalKey);
  }, [closeModal, game, modalMode]);
  const ability = (action: Ability) => {
    if (!playingControls || !run) return;
    window.clearTimeout(queuedAbility.current);
    const attempt = (buffer: boolean) => {
      if (game.snapshot().run !== run) return;
      const used = game.useAbility(action);
      if (used) {
        setAbilityHint(null);
        return;
      }
      if (
        buffer &&
        action === 'skill' &&
        run.kit &&
        run.kit.charges > 0 &&
        run.timeMs < run.kit.skillReadyAt
      ) {
        const wait = run.kit.skillReadyAt - run.timeMs;
        if (wait > 0 && wait <= 140) {
          queuedAbility.current = window.setTimeout(
            () => attempt(false),
            wait + 4
          );
          return;
        }
      }
      if (run.rules.TACTICAL_REDESIGN > 0 && run.kit) {
        const hasAmmo =
          action === 'flash'
            ? run.kit.flash
            : action === 'flare'
              ? run.kit.flare
              : run.kit.charges > 0 && run.timeMs >= run.kit.skillReadyAt;
        if (hasAmmo) {
          const hint =
            action === 'flash'
              ? GAME_TEXT.needVisibleHunterFlash
              : cast?.runner === 'knight'
                ? GAME_TEXT.needChargingHunterBash
                : GAME_TEXT.needAdjacentCrackedWall;
          setAbilityHint(hint);
          window.clearTimeout(hintTimer.current);
          hintTimer.current = window.setTimeout(() => setAbilityHint(null), 2200);
        }
      }
    };
    attempt(true);
  };
  useKeyboard(
    move,
    replay,
    Boolean(run) && !pauseOpen && !paused && !showingTitle,
    run ? moveDelay(run) : 110,
    run?.kit && phase === 'playing' ? ability : undefined,
    phase !== 'result' && !showingTitle ? openPause : undefined
  );

  if (!run || !daily || !cast) {
    return (
      <main className="entry-shell loading-screen">
        <div className="cabinet load-panel">
          <h1 className="pixel">{GAME_TEXT.brand}</h1>
          <p role="status">{message || GAME_TEXT.loadingDefault}</p>
          {connection === 'failed' && (
            <button
              className="nes-btn is-success primary"
              onClick={() => {
                void game.load();
              }}
            >
              {GAME_TEXT.tryAgain} <Icon name="replay" />
            </button>
          )}
        </div>
      </main>
    );
  }

  const sound = (
    <button
      type="button"
      className="nes-btn quiet icon-button"
      aria-label={muted ? GAME_TEXT.unmuteAudio : GAME_TEXT.muteAudio}
      aria-pressed={muted}
      title={muted ? GAME_TEXT.unmuteAudio : GAME_TEXT.muteAudio}
      onClick={toggle}
    >
      <Icon name={muted ? 'mute' : 'sound'} />
    </button>
  );

  const hunterInfo = localizedHunter(cast.hunter);
  const fieldGuide = modalMode !== 'none' && (
    <section
      className="pause-overlay"
      aria-label={
        modalMode === 'guide' ? GAME_TEXT.guideAria : GAME_TEXT.pauseAria
      }
    >
      <div className="nes-container is-dark pause-panel">
        <div className="pause-head">
          <div>
            <p className="eyebrow">{daily.dateKey} UTC</p>
            <h2 className="pixel">
              {modalMode === 'guide'
                ? GAME_TEXT.guideHeading
                : GAME_TEXT.pauseHeading}
            </h2>
          </div>
          <button
            type="button"
            className="nes-btn quiet pause-toggle"
            aria-pressed={reducedMotion}
            onClick={toggleReducedMotion}
          >
            {reducedMotion ? GAME_TEXT.motionLow : GAME_TEXT.motionStd}
          </button>
        </div>
        <div className="pause-rules">
          <p>
            {GAME_TEXT.guideGoal(
              run.rules.MONSTER_SPAWN_STEP,
              run.rules.EXIT_RELIC_GOAL,
              run.maze.totalRelics
            )}
            <b>S+</b>
          </p>
        </div>
        <p className="pause-tip">
          <b>{GAME_TEXT.guideHunterTitle(hunterInfo.name, hunterInfo.skill)}</b>{' '}
          {hunterInfo.tell}
        </p>
        <div className="pause-grid">
          <div>
            <strong>{GAME_TEXT.guideControlsTitle}</strong>
            <p>
              {GAME_TEXT.guideMove} {GAME_TEXT.guideMoveKeys}
            </p>
            <p>
              <kbd>Space</kbd> {GAME_TEXT.guideSpace}
            </p>
            <p>
              <kbd>Q</kbd> / <kbd>E</kbd> {GAME_TEXT.guideTools}
            </p>
            <p>
              <kbd>P</kbd> / <kbd>Esc</kbd> {GAME_TEXT.guidePause}
            </p>
          </div>
          <div>
            <strong>{GAME_TEXT.guideItemsTitle}</strong>
            <p className="pause-legend">
              <span>{GAME_TEXT.guideGoldChest}</span>
              <span>{GAME_TEXT.guideBoonChest}</span>
              <span>{GAME_TEXT.guideCursedChest}</span>
              <span>{GAME_TEXT.guideMud}</span>
            </p>
          </div>
        </div>
        <div className="pause-actions">
          <button
            type="button"
            className="nes-btn is-success primary"
            onClick={closeModal}
          >
            {modalMode === 'guide' ? GAME_TEXT.backBtn : GAME_TEXT.resumeBtn}
          </button>
          {modalMode === 'guide' ? (
            <button
              type="button"
              className="nes-btn quiet"
              onClick={() => {
                closeModal();
                setArmed(true);
              }}
            >
              {GAME_TEXT.enterDarkBtn}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="nes-btn quiet"
                onClick={() => {
                  closeModal();
                  setArmed(true);
                  game.restart();
                }}
              >
                {GAME_TEXT.restartBtn}
              </button>
              {run.kit && (
                <button
                  type="button"
                  className="nes-btn quiet"
                  onClick={() => {
                    closeModal();
                    setArmed(false);
                    game.restart();
                  }}
                >
                  {GAME_TEXT.switchRunnerBtn}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );

  if (showingTitle) {
    return (
      <main className="entry-shell">
        <Entrance
          daily={daily}
          runner={cast.runner}
          mastery={game.dailyMastery(daily.dateKey)}
          onEnter={() => setArmed(true)}
          onGuide={openGuide}
          sound={sound}
          loadout={
            run.kit && (
              <LoadoutPicker
                cast={cast}
                {...(run.rules.APEX_EDITION ? { dateKey: daily.dateKey } : {})}
                select={game.selectRunner}
              />
            )
          }
        />
        {fieldGuide}
      </main>
    );
  }

  const kit = run.kit;
  const {
    steps,
    hunter,
    flare,
    exitUnlocked,
    relicsNeeded,
    styleScore,
    combo,
    adrenaline,
    beaconLive,
    boonBadge,
    apexOverdrive,
    remaining,
    urgentCounter,
    pressure,
    headline,
    mode,
  } = deriveHudState(run, daily, start, phase, danger);
  const runnerKit = localizedRunner(cast.runner);
  const goalTotal = run.rules.EXIT_RELIC_GOAL;
  const objectiveCopy =
    goalTotal > 0
      ? exitUnlocked
        ? GAME_TEXT.objUnlocked
        : GAME_TEXT.objCollect(Math.min(run.relics, goalTotal), goalTotal)
      : GAME_TEXT.objLegacy;

  return (
    <main className="game-shell">
      <section
        className="cabinet game-cabinet"
        data-pressure={pressure}
        data-loadout={Boolean(kit)}
      >
        <header className="cabinet-strip game-strip">
          <span className="game-brand pixel">{GAME_TEXT.brand}</span>
          <span className="run-mode">
            <Icon name="calendar" />{' '}
            <time dateTime={daily.dateKey}>{daily.dateKey.slice(5)} UTC</time>
            <span>{mode}</span>
          </span>
          <div className="strip-end">
            {phase !== 'result' && (
              <button
                type="button"
                className="nes-btn quiet icon-button"
                aria-label={GAME_TEXT.pauseAria}
                aria-pressed={modalMode === 'pause'}
                title={GAME_TEXT.pauseTitle}
                onClick={modalMode === 'pause' ? closeModal : openPause}
              >
                <Icon name="pause" />
              </button>
            )}
            {sound}
          </div>
        </header>
        <div
          className="objective-bar"
          data-unlocked={exitUnlocked}
          role="status"
        >
          {goalTotal > 0 && (
            <span className="objective-pips" aria-hidden="true">
              {Array.from({ length: goalTotal }, (_, i) => (
                <i key={i} data-filled={i < run.relics}>
                  {i < run.relics ? '◆' : '◇'}
                </i>
              ))}
            </span>
          )}
          <strong className="objective-text">{objectiveCopy}</strong>
          <span className="objective-phase" data-hunt={hunter}>
            {hunter
              ? GAME_TEXT.objHuntPill
              : GAME_TEXT.objSafePill(remaining)}
          </span>
        </div>
        <div className="play-layout">
          <div className="board-area">
            <MazeCanvas
              run={run}
              move={move}
              warning={danger?.period ?? null}
              warningAngle={danger?.angle ?? null}
              cast={cast}
              wallHit={wallHit}
              paused={paused}
              reducedMotion={reducedMotion}
              subscribeFrame={game.subscribeFrame}
            />
            {abilityHint && phase === 'playing' && (
              <p className="ability-hint" role="status">
                {abilityHint}
              </p>
            )}
            {run.status === 'idle' && !pauseOpen && goalTotal > 0 && (
              <div className="opening-card" role="note">
                <strong>{GAME_TEXT.openingTitle}</strong>
                <p>
                  {GAME_TEXT.openingGoalLine(
                    goalTotal,
                    run.rules.MONSTER_SPAWN_STEP
                  )}
                </p>
                <p>{GAME_TEXT.openingSkillLine(runnerKit.skill)}</p>
                <p>{GAME_TEXT.openingItemLine}</p>
                <span>{GAME_TEXT.openingDismiss}</span>
              </div>
            )}
          </div>
          <aside className="run-panel">
            <div className="run-status">
              <span className="status-label" role="status">
                <i />
                {headline}
              </span>
              <span
                className="head-start"
                aria-label={
                  hunter
                    ? GAME_TEXT.headStartActive
                    : GAME_TEXT.headStartSteps(remaining)
                }
              >
                {Array.from(
                  { length: run.rules.MONSTER_SPAWN_STEP },
                  (_, index) => (
                    <i key={index} data-filled={index >= remaining} />
                  )
                )}
              </span>
            </div>
            <div className="run-stats">
              <div>
                <span>
                  <Icon name="clock" /> {GAME_TEXT.timeLabel}
                </span>
                <strong className="pixel">
                  <time>{formatSeconds(run.timeMs)}</time>
                </strong>
              </div>
              <div>
                <span>
                  <Icon name="run" /> {GAME_TEXT.stepsLabel}
                </span>
                <strong
                  className="pixel"
                  aria-label={GAME_TEXT.stepsAria(steps)}
                >
                  {steps}
                </strong>
              </div>
              <div>
                <span>
                  <Icon name="relic" /> {GAME_TEXT.relicsLabel}
                </span>
                <strong
                  className="pixel"
                  aria-label={GAME_TEXT.relicsAria(
                    run.relics,
                    run.maze.totalRelics
                  )}
                >
                  {run.relics}
                  <small>/{run.maze.totalRelics}</small>
                </strong>
              </div>
              {styleScore > 0 && (
                <div className="style-stat">
                  <span>
                    {combo >= 2
                      ? GAME_TEXT.comboPrefix(combo)
                      : GAME_TEXT.outplayStat}
                  </span>
                  <strong className="pixel">+{styleScore}</strong>
                </div>
              )}
            </div>
            <div className="runner-readout">
              <div className="runner-badge">
                <RunnerSprite runner={cast.runner} />
              </div>
              <div>
                <span>{GAME_TEXT.runnerLabel}</span>
                <b>{castName(cast.runner)}</b>
              </div>
              {beaconLive ? (
                <span className="apex-readout">{GAME_TEXT.badgeHunted}</span>
              ) : flare ? (
                <span className="flare-readout">{GAME_TEXT.badgeFlare}</span>
              ) : adrenaline ? (
                <span className="rush-readout">{GAME_TEXT.badgeRush}</span>
              ) : boonBadge ? (
                <span className="boon-readout">{boonBadge}</span>
              ) : apexOverdrive ? (
                <span className="apex-readout">{GAME_TEXT.badgeApex}</span>
              ) : null}
            </div>
            {kit && <AbilityBar run={run} use={ability} urgent={urgentCounter} />}
            <div className="play-controls">
              <div
                className="direction-pad"
                role="group"
                aria-label={GAME_TEXT.dirAria}
              >
                {pad.map((direction) => (
                  <button
                    type="button"
                    key={direction}
                    data-direction={direction}
                    className="nes-btn quiet direction"
                    aria-label={GAME_TEXT.dirMove(direction)}
                    disabled={phase === 'result'}
                    onClick={() => move(direction)}
                  >
                    <Icon name="up" />
                    <kbd>{GAME_TEXT.dirKeys[direction]}</kbd>
                  </button>
                ))}
              </div>
              <p className="control-copy">
                <span>{GAME_TEXT.moveHintA}</span>
                <span>{GAME_TEXT.moveHintB}</span>
              </p>
            </div>
            <div className="exit-key" data-unlocked={exitUnlocked}>
              <Icon name={exitUnlocked ? 'flag' : 'relic'} />{' '}
              {exitUnlocked
                ? run.rules.EXIT_RELIC_GOAL > 0
                  ? GAME_TEXT.coachUnlockedApex
                  : GAME_TEXT.coachUnlockedLegacy
                : !hunter && steps === 0 && run.rules.EXIT_RELIC_GOAL > 0
                  ? GAME_TEXT.coachStart(
                      run.rules.MONSTER_SPAWN_STEP,
                      relicsNeeded
                    )
                  : !hunter
                    ? GAME_TEXT.coachEarly(remaining)
                    : GAME_TEXT.coachHunt(relicsNeeded)}
            </div>
          </aside>
        </div>
        {phase === 'playing' && connection === 'failed' && (
          <div className="network-hint" role="status">
            {message}
            <button
              className="nes-btn quiet"
              onClick={() => {
                void game.claim();
              }}
            >
              {GAME_TEXT.retry}
            </button>
          </div>
        )}
        {phase === 'result' && shownResultRun === run && (
          <Results
            state={state}
            mastery={game.dailyMastery(daily.dateKey)}
            replay={replay}
            {...(run.kit ? { changeRunner: switchRunner } : {})}
            retry={game.retryResult}
          />
        )}
        {fieldGuide}
      </section>
    </main>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <Game />
    </StrictMode>
  );
