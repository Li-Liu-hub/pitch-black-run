import type { Run } from '../shared/engine.ts';
import type {
  DailyResponse,
  FinishResponse,
  StartRequest,
  StartResponse,
} from '../shared/api.ts';
import { GAME_TEXT } from './locale.ts';

export class RequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(
  path: string,
  method = 'GET',
  payload?: unknown
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    ...(payload === undefined
      ? {}
      : {
          body: JSON.stringify(payload),
          headers: { 'content-type': 'application/json' },
        }),
  });
  if (!response.ok) {
    const issue: { message?: string } | null = await response
      .json()
      .catch(() => null);
    throw new RequestError(
      response.status,
      issue?.message ?? GAME_TEXT.serviceUnavailable
    );
  }
  return response.json();
}

export const fetchDaily = () => request<DailyResponse>('/daily');
export const startOnline = (payload: StartRequest) =>
  request<StartResponse>('/run/start', 'POST', payload);

export function escapeRate({ attempts, escapes }: DailyResponse['dailyStats']) {
  return GAME_TEXT.escapeRate(attempts, escapes);
}

export function submitResult(run: Run, start: StartResponse) {
  if (!start.runId || (run.status !== 'caught' && run.status !== 'escaped'))
    throw new Error(GAME_TEXT.requireFinished);
  const payload = {
    runId: start.runId,
    dateKey: start.dateKey,
    steps: run.moves.length,
    relics: run.relics,
    timeMs: run.timeMs,
    ...(run.kit ? { actions: run.actions } : {}),
  };
  return run.status === 'escaped'
    ? request<FinishResponse>('/complete', 'POST', payload)
    : request<FinishResponse>('/death', 'POST', { ...payload, ...run.player });
}
