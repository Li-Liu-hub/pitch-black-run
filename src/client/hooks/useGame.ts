import { useEffect, useState, useSyncExternalStore } from 'react';
import { context } from '@devvit/web/client';
import type {
  DailyResponse,
  FinishResponse,
  StartResponse,
} from '../../shared/api.ts';
import { GRACE_MS } from '../../shared/constants.ts';
import { moveDelay } from '../../shared/arsenal.ts';
import {
  advanceRun,
  createRun,
  moveRun,
  activateAbility,
  type Run,
} from '../../shared/engine.ts';
import { generateMaze } from '../../shared/maze.ts';
import { evaluateStars, scoreRun } from '../../shared/share.ts';
import type { Direction } from '../../shared/types.ts';
import {
  RUNNERS,
  type Ability,
  type Runner,
} from '../../shared/loadout.ts';
import { chooseCast, restoreCast, type Cast } from '../cast.ts';
import {
  fetchDaily,
  RequestError,
  startOnline,
  submitResult,
} from '../game-api.ts';
import {
  ActiveClock,
  canRestoreDate,
  isFinished,
  restoreRun,
  type SessionSnapshot,
} from '../session.ts';
import {
  clearSessionSnapshot,
  loadMastery,
  loadSessionSnapshot,
  saveMastery,
  saveSessionSnapshot,
  type DailyMastery,
} from '../storage.ts';
import type { SaveStatus } from '../result-client.ts';
import { GAME_TEXT } from '../locale.ts';

export type { DailyMastery };

export type GameState = {
  daily: DailyResponse | null;
  run: Run | null;
  phase: 'title' | 'playing' | 'result';
  start: StartResponse | null;
  clientRunId: string | null;
  connection: 'loading' | 'ready' | 'starting' | 'failed' | 'denied';
  message: string;
  paused: boolean;
  saveStatus: SaveStatus;
  receipt: FinishResponse | null;
  cast: Cast | null;
};

export type MoveResponse =
  { kind: 'moved' | 'ignored' | 'wall' } | { kind: 'cooldown'; delay: number };

class GameSession {
  private listeners = new Set<() => void>();
  private frameListeners = new Set<() => void>();
  private clock = new ActiveClock();
  private requestVersion = 0;
  private frame = 0;
  private masteryMap = new Map<string, DailyMastery>();
  private saving = new Set<string>();
  private mounted = false;
  private state: GameState = {
    daily: null,
    run: null,
    phase: 'title',
    start: null,
    clientRunId: null,
    connection: 'loading',
    message: '',
    paused: false,
    saveStatus: 'idle',
    receipt: null,
    cast: null,
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.state;

  subscribeFrame = (listener: () => void) => {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  };

  private publish(patch: Partial<GameState> = {}) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
    this.scheduleFrame();
  }

  private denyAccess(message: string) {
    this.clock.reset();
    this.publish({
      daily: null,
      run: null,
      phase: 'title',
      start: null,
      clientRunId: null,
      cast: null,
      receipt: null,
      saveStatus: 'idle',
      connection: 'denied',
      message,
    });
  }

  private persist() {
    const { daily, run, clientRunId, start, receipt, cast } = this.state;
    const postId = context?.postId;
    if (!run || !daily || !clientRunId) {
      clearSessionSnapshot(postId);
      return;
    }
    const snap: SessionSnapshot = {
      version: 1,
      owner: daily.user.username,
      daily,
      clientRunId,
      start,
      moves: run.moves,
      ...(run.kit ? { actions: run.actions } : {}),
      timeMs: run.timeMs,
      ...(receipt ? { receipt } : {}),
      ...(cast ? { cast } : {}),
    };
    saveSessionSnapshot(postId, snap);
  }

  private useDaily(daily: DailyResponse) {
    this.clock.reset();
    const currentMaze = this.state.run?.maze;
    const picked = this.state.cast?.runner;
    const starter: Runner =
      picked && RUNNERS.includes(picked)
        ? picked
        : chooseCast(crypto.randomUUID()).runner === 'delver'
          ? 'delver'
          : 'knight';
    const run = createRun(
      currentMaze?.dateKey === daily.dateKey
        ? currentMaze
        : generateMaze(daily.dateKey),
      undefined,
      starter
    );
    this.publish({
      daily,
      run,
      phase: 'title',
      start: null,
      clientRunId: null,
      connection: 'ready',
      message: '',
      receipt: null,
      saveStatus: 'idle',
      cast: run.kit?.cast ?? chooseCast(crypto.randomUUID()),
    });
  }

  load = async (recover = true) => {
    const version = ++this.requestVersion;
    const initialRun = this.state.run;
    if (!this.state.daily) this.publish({ connection: 'loading', message: '' });
    try {
      const daily = await fetchDaily();
      if (!this.mounted || version !== this.requestVersion) return;
      if (
        initialRun &&
        (this.state.run !== initialRun ||
          this.state.phase !== 'title' ||
          (!recover && initialRun.maze.dateKey === daily.dateKey))
      ) {
        if (this.state.daily?.dateKey === daily.dateKey)
          this.publish({ daily });
        return;
      }
      const saved = recover ? loadSessionSnapshot(context?.postId) : null;
      if (
        saved &&
        saved.owner === daily.user.username &&
        canRestoreDate(saved.daily.dateKey, daily.dateKey, Date.now(), GRACE_MS)
      ) {
        const run = restoreRun(saved);
        if (run) {
          this.clock.start(performance.now(), run.timeMs);
          this.publish({
            daily: saved.daily.dateKey === daily.dateKey ? daily : saved.daily,
            run,
            phase: isFinished(run) ? 'result' : 'playing',
            start: saved.start,
            clientRunId: saved.clientRunId,
            connection: 'ready',
            message: '',
            receipt: saved.receipt ?? null,
            saveStatus: saved.receipt ? 'saved' : 'idle',
            cast: run.kit?.cast ?? restoreCast(saved.cast, saved.clientRunId),
          });
          if (!saved.start) void this.claim();
          else if (!saved.receipt)
            void this.save(run, saved.start, saved.clientRunId);
          return;
        }
      }
      this.useDaily(daily);
      this.persist();
    } catch (error) {
      if (!this.mounted || version !== this.requestVersion) return;
      if (error instanceof RequestError && error.status === 403) {
        this.denyAccess(error.message);
        return;
      }
      if (!this.state.daily) {
        this.publish({
          connection: 'failed',
          message: GAME_TEXT.connectLoadErr,
        });
      }
    }
  };

  claim = async () => {
    const { clientRunId, daily, run } = this.state;
    if (
      !clientRunId ||
      !daily ||
      !run ||
      this.state.connection === 'starting' ||
      this.state.start
    )
      return;
    this.publish({ connection: 'starting', message: '' });
    try {
      const start = await startOnline({
        dateKey: daily.dateKey,
        clientRunId,
        ...(run.kit ? { runner: run.kit.cast.runner } : {}),
      });
      if (!this.mounted) return;
      if (this.state.clientRunId === clientRunId) {
        this.publish({ start, connection: 'ready' });
        this.persist();
      }
      void this.save(run, start, clientRunId);
    } catch (error) {
      if (!this.mounted || this.state.clientRunId !== clientRunId) return;
      if (error instanceof RequestError && error.status === 403) {
        this.denyAccess(error.message);
        return;
      }
      if (
        error instanceof RequestError &&
        error.status === 409 &&
        !isFinished(run)
      ) {
        this.clock.reset();
        this.publish({
          run: null,
          phase: 'title',
          start: null,
          clientRunId: null,
          connection: 'loading',
          daily: null,
        });
        this.persist();
        await this.load(false);
      } else {
        this.publish({
          connection: 'failed',
          message: GAME_TEXT.connectLostErr,
          ...(isFinished(run) ? { saveStatus: 'failed' } : {}),
        });
      }
    }
  };

  private save = async (
    run: Run,
    start: StartResponse,
    clientRunId: string
  ) => {
    if (!start.runId || !isFinished(run) || this.saving.has(clientRunId))
      return;
    this.saving.add(clientRunId);
    const isCurrent = () =>
      this.mounted && this.state.clientRunId === clientRunId;
    if (isCurrent()) this.publish({ saveStatus: 'saving' });
    try {
      const receipt = await submitResult(run, start);
      if (!isCurrent()) return;
      const current = this.state.daily;
      const daily = current
        ? {
            ...current,
            dailyStats: receipt.dailyStats,
            leaderboard: receipt.leaderboard,
            user: receipt.user,
          }
        : null;
      this.publish({ daily, receipt, saveStatus: 'saved' });
      this.persist();
    } catch {
      if (isCurrent()) this.publish({ saveStatus: 'failed' });
    } finally {
      this.saving.delete(clientRunId);
    }
  };

  retryResult = () => {
    const { run, start, clientRunId, receipt } = this.state;
    if (!run || !clientRunId || receipt) return;
    if (start) void this.save(run, start, clientRunId);
    else void this.claim();
  };

  dailyMastery = (dateKey: string): DailyMastery => {
    let record = this.masteryMap.get(dateKey);
    if (!record) {
      record = loadMastery(dateKey);
      this.masteryMap.set(dateKey, record);
    }
    return record;
  };

  private recordMastery(run: Run) {
    if (run.status !== 'escaped' && run.status !== 'caught') return;
    const prev = this.dailyMastery(run.maze.dateKey);
    const mode = this.state.start?.mode ?? 'practice';
    const score = scoreRun(
      run.status,
      run.relics,
      run.timeMs,
      mode,
      run.rules,
      run.kit?.styleScore ?? 0
    );
    const earned = evaluateStars(
      run.status,
      run.relics,
      run.maze.totalRelics,
      run.kit?.styleScore ?? 0,
      run.kit?.maxCombo ?? 0
    );
    const survived = prev.survived || earned.survived;
    const allRelics = prev.allRelics || earned.allRelics;
    const outplay = prev.outplay || earned.outplay;
    let bestByRelics = prev.bestByRelics;
    if (run.status === 'escaped') {
      const rKey = String(run.relics);
      const curBest = prev.bestByRelics?.[rKey];
      const steps = run.moves.length;
      const better =
        !curBest ||
        steps < curBest.steps ||
        (steps === curBest.steps && run.timeMs < curBest.timeMs);
      if (better) {
        bestByRelics = {
          ...(prev.bestByRelics ?? {}),
          [rKey]: { steps, timeMs: run.timeMs },
        };
      }
    }
    const next: DailyMastery = {
      survived,
      allRelics,
      outplay,
      count: Number(survived) + Number(allRelics) + Number(outplay),
      bestScore: Math.max(prev.bestScore, score),
      runs: prev.runs + 1,
      ...(bestByRelics ? { bestByRelics } : {}),
    };
    this.masteryMap.set(run.maze.dateKey, next);
    saveMastery(run.maze.dateKey, next);
  }

  private finish(run: Run) {
    this.recordMastery(run);
    this.publish({
      phase: 'result',
      ...(this.state.connection === 'failed' ? { saveStatus: 'failed' } : {}),
    });
    this.persist();
    const { start, clientRunId } = this.state;
    if (start && clientRunId) void this.save(run, start, clientRunId);
  }

  move = (direction: Direction): MoveResponse => {
    const { run, phase } = this.state;
    if (!run || phase === 'result' || this.clock.paused)
      return { kind: 'ignored' };
    const now = performance.now();
    const accepted = moveRun(run, direction, this.clock.read(now));
    if (phase === 'title' && accepted) {
      this.clock.start(now);
      this.publish({
        clientRunId: crypto.randomUUID(),
        phase: isFinished(run) ? 'result' : 'playing',
      });
      this.persist();
      void this.claim();
      return { kind: 'moved' };
    }
    if (isFinished(run)) this.finish(run);
    else if (accepted) this.publish();
    if (accepted && !isFinished(run)) this.persist();
    if (accepted) return { kind: 'moved' };
    if (isFinished(run)) return { kind: 'ignored' };
    if (run.timeMs < run.lockUntil) {
      const lockDelay = run.lockUntil - run.timeMs;
      return lockDelay <= 165
        ? { kind: 'cooldown', delay: lockDelay }
        : { kind: 'ignored' };
    }
    const last = run.moves.at(-1);
    const delay = last ? last.timeMs + moveDelay(run) - run.timeMs : 0;
    return delay > 0 ? { kind: 'cooldown', delay } : { kind: 'wall' };
  };

  selectRunner = (runner: Runner) => {
    const { run, phase } = this.state;
    if (
      !run?.kit ||
      phase !== 'title' ||
      run.moves.length ||
      !RUNNERS.includes(runner)
    )
      return;
    const next = createRun(run.maze, run.rules, runner);
    this.publish({ run: next, cast: next.kit?.cast ?? null });
  };

  useAbility = (ability: Ability): boolean => {
    const { run, phase } = this.state;
    if (!run?.kit || phase !== 'playing' || this.clock.paused) return false;
    const used = activateAbility(
      run,
      ability,
      this.clock.read(performance.now())
    );
    if (isFinished(run)) this.finish(run);
    else if (used) {
      this.publish();
      this.persist();
    }
    return used;
  };

  private scheduleFrame() {
    if (this.mounted && this.state.phase === 'playing' && !this.clock.paused) {
      if (!this.frame) this.frame = requestAnimationFrame(this.tick);
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  private tick = (now: number) => {
    this.frame = 0;
    const { run, phase } = this.state;
    if (run && phase === 'playing' && !this.clock.paused) {
      const before = run.timeMs;
      const monster = run.monster;
      const hunt = run.hunt?.mode;
      const cue = run.kit?.cue;
      advanceRun(run, this.clock.read(now));
      if (isFinished(run)) {
        this.finish(run);
      } else {
        const time = run.timeMs;
        const expires = (until: number) => before < until && time >= until;
        if (
          Math.floor((before + 50) / 100) !== Math.floor((time + 50) / 100) ||
          monster !== run.monster ||
          hunt !== run.hunt?.mode ||
          cue !== run.kit?.cue ||
          expires(run.lockUntil) ||
          expires(run.enrageUntil) ||
          expires(run.flareUntil) ||
          expires(run.stunUntil)
        )
          this.publish();
        for (const listener of this.frameListeners) listener();
      }
    }
    this.scheduleFrame();
  };

  pause = (reason: string, value: boolean) => {
    this.clock.pause(reason, value, performance.now());
    this.publish({ paused: this.clock.paused });
    this.persist();
  };

  private onVisibility = () => this.pause('hidden', document.hidden);
  private onPageHide = () => this.persist();

  restart = () => {
    if (!this.state.daily) return;
    this.useDaily(this.state.daily);
    this.persist();
    void this.load(false);
  };

  mount = () => {
    this.mounted = true;
    this.onVisibilityWithoutPersist();
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    this.scheduleFrame();
    void this.load();
    return () => {
      this.mounted = false;
      document.removeEventListener('visibilitychange', this.onVisibility);
      window.removeEventListener('pagehide', this.onPageHide);
      this.scheduleFrame();
    };
  };

  private onVisibilityWithoutPersist() {
    this.clock.pause('hidden', document.hidden, performance.now());
    this.publish({ paused: this.clock.paused });
  }
}

export function useGame() {
  const [game] = useState(() => new GameSession());
  const state = useSyncExternalStore(game.subscribe, game.snapshot);
  useEffect(() => game.mount(), [game]);
  return { game, state };
}
