import type { RunAction } from './engine.ts';
import type { Runner } from './loadout.ts';
import type { RunMode } from './types.ts';

export type DailyStats = { attempts: number; escapes: number };
export type LeaderboardEntry = {
  username: string;
  score: number;
  timeMs: number;
  relics: number;
};
export type UserDailyStats = {
  username: string | null;
  streak: number;
  bestStreak: number;
  hasStartedFirstRunToday: boolean;
  hasFinishedFirstRunToday: boolean;
  firstRunOutcome: 'escaped' | 'caught' | null;
  bestScoreToday: number;
};
export type DailyResponse = {
  dateKey: string;
  dailyStats: DailyStats;
  leaderboard: LeaderboardEntry[];
  user: UserDailyStats;
};
export type StartRequest = {
  dateKey: string;
  clientRunId: string;
  runner?: Runner;
};
export type StartResponse = {
  runId: string | null;
  dateKey: string;
  mode: RunMode;
};

export type FinishRequest = {
  runId: string;
  dateKey: string;
  steps: number;
  relics: number;
  timeMs: number;
  actions?: readonly RunAction[];
};
export type DeathRequest = FinishRequest & { x: number; y: number };

type FinishBase = {
  score: number;
  isFirstRun: boolean;
  leaderboard: LeaderboardEntry[];
  dailyStats: DailyStats;
  user: UserDailyStats;
};
export type DeathResponse = FinishBase & {
  outcome: 'caught';
  score: 0;
};
export type CompleteResponse = FinishBase & {
  outcome: 'escaped';
  isNewBest: boolean;
  rank: number;
};
export type FinishResponse = DeathResponse | CompleteResponse;
