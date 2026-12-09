import type {
  DailyResponse,
  FinishResponse,
  StartResponse,
} from '../shared/api.ts';
import { DAY_MS } from '../shared/constants.ts';
import {
  advanceRun,
  createRun,
  replayActions,
  type Move,
  type Run,
  type RunAction,
} from '../shared/engine.ts';
import { generateMaze } from '../shared/maze.ts';
import { RUNNERS } from '../shared/loadout.ts';
import type { Cast } from './cast.ts';

export class ActiveClock {
  private elapsed = 0;
  private since: number | null = null;
  private started = false;
  private pauses = new Set<string>();

  read(now: number) {
    return Math.floor(
      this.elapsed + (this.since === null ? 0 : Math.max(0, now - this.since))
    );
  }
  start(now: number, elapsed = 0) {
    this.started = true;
    this.elapsed = elapsed;
    this.since = this.pauses.size ? null : now;
  }
  pause(reason: string, paused: boolean, now: number) {
    if (paused) this.pauses.add(reason);
    else this.pauses.delete(reason);
    if (this.pauses.size && this.since !== null) {
      this.elapsed += Math.max(0, now - this.since);
      this.since = null;
    } else if (!this.pauses.size && this.since === null && this.started) {
      this.since = now;
    }
  }
  reset() {
    this.elapsed = 0;
    this.since = null;
    this.started = false;
  }
  get paused() {
    return this.pauses.size > 0;
  }
}

export type SessionSnapshot = {
  version: 1;
  owner: string | null;
  daily: DailyResponse;
  clientRunId: string;
  start: StartResponse | null;
  moves: Move[];
  actions?: RunAction[];
  timeMs: number;
  receipt?: FinishResponse;
  cast?: Cast;
};

export function restoreRun(data: SessionSnapshot): Run | null {
  if (data.version !== 1 || data.moves[0]?.timeMs !== 0) return null;
  const runner = RUNNERS.find((name) => name === data.cast?.runner);
  const run = createRun(generateMaze(data.daily.dateKey), undefined, runner);
  if (run.kit && !runner) return null;
  if (!replayActions(run, run.kit ? (data.actions ?? []) : data.moves))
    return null;
  if (data.timeMs < run.timeMs) return null;
  advanceRun(run, data.timeMs);
  return run;
}

export const isFinished = (run: Run) =>
  run.status === 'escaped' || run.status === 'caught';
export const canRestoreDate = (
  oldDate: string,
  currentDate: string,
  now: number,
  graceMs: number
) =>
  oldDate === currentDate ||
  (oldDate < currentDate &&
    now < Date.parse(currentDate) + graceMs &&
    Date.parse(currentDate) - Date.parse(oldDate) === DAY_MS);
