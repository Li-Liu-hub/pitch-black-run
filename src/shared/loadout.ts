import { DAY_MS } from './constants.ts';
import type { Run } from './engine.ts';
import type { DailyBoon } from './types.ts';

export type Runner = 'knight' | 'delver';
export type Hunter = 'wolf' | 'lion' | 'tiger';
export const RUNNERS: readonly Runner[] = ['knight', 'delver'];
export const HUNTERS: readonly Hunter[] = ['wolf', 'lion', 'tiger'];
export const BOONS: readonly DailyBoon[] = ['torch', 'windstep', 'frostward'];
export type Ability = 'skill' | 'flare' | 'flash';
export type Cast = Readonly<{ runner: Runner; hunter: Hunter }>;

export const BOON_KITS: Record<
  DailyBoon,
  { name: string; badge: string; description: string }
> = {
  torch: {
    name: 'Blazing Torch',
    badge: 'Torch +1',
    description: 'Permanent +1 torchlight radius this run.',
  },
  windstep: {
    name: 'Windstep',
    badge: 'Speed +12%',
    description: 'Permanent +12% faster movement this run.',
  },
  frostward: {
    name: 'Frost Ward',
    badge: 'Frost Ward',
    description: 'Negates next mud or roar & freezes hunter 1.4s.',
  },
};

export function dailyBoon(dateKey: string): DailyBoon {
  const day = Math.round(
    (Date.parse(dateKey) - Date.parse('2026-12-01')) / DAY_MS
  );
  return BOONS[((day % BOONS.length) + BOONS.length) % BOONS.length] ?? 'torch';
}

export const RUNNER_KITS: Record<
  Runner,
  {
    name: string;
    skill: string;
    tag: string;
    description: string;
    passive: string;
    moveMs: number;
    mudMs: number;
    flareBonus: number;
  }
> = {
  knight: {
    name: 'Knight',
    skill: 'Brace',
    tag: 'Parry chain',
    description: 'Parry a hit or roar: stun +150, rush, & refund charge!',
    passive: 'Roars slow you for half as long.',
    moveMs: 110,
    mudMs: 800,
    flareBonus: 0,
  },
  delver: {
    name: 'Delver',
    skill: 'Sure Foot',
    tag: 'Wall breach',
    description: 'Ignore mud & roars (3.2s) and smash through 1 thin wall!',
    passive: 'Halves mud recovery.',
    moveMs: 110,
    mudMs: 400,
    flareBonus: 0,
  },
};

export const TUNED_RUNNER_MOVE_MS: Record<Runner, number> = {
  knight: 135,
  delver: 135,
};

export const TUNED_RUNNER_MUD_MS: Record<Runner, number> = {
  knight: 750,
  delver: 320,
};

export const HUNTER_KITS: Record<
  Hunter,
  { name: string; skill: string; tell: string; pace: number; rage: number }
> = {
  wolf: {
    name: 'Wolf',
    skill: 'Pounce',
    tell: 'Flanks ahead — sidestep Pounce into a wall to stun it (+150).',
    pace: 555,
    rage: 420,
  },
  lion: {
    name: 'Lion',
    skill: 'Roar',
    tell: 'Guards the open exit — parry or interrupt its Roar (+150).',
    pace: 740,
    rage: 550,
  },
  tiger: {
    name: 'Tiger',
    skill: 'Ambush',
    tell: 'Stalks in the dark — hit Flare [Q] during Ambush to expose (+150).',
    pace: 650,
    rage: 480,
  },
};

const TUNED_HUNTER_PACES: Record<Hunter, { pace: number; rage: number }> = {
  wolf: { pace: 295, rage: 235 },
  lion: { pace: 355, rage: 285 },
  tiger: { pace: 325, rage: 260 },
};

export function dailyHunter(dateKey: string): Hunter {
  const day = Math.round(
    (Date.parse(dateKey) - Date.parse('2026-12-01')) / DAY_MS
  );
  return (
    HUNTERS[((day % HUNTERS.length) + HUNTERS.length) % HUNTERS.length] ??
    'wolf'
  );
}

export function hunterPaces(run: Run) {
  const hunter = run.kit?.cast.hunter;
  const pacePct = run.rules.HUNTER_PACE_PERCENT / 100;
  if (hunter && run.rules.CHASE_REBALANCE) {
    const baseStats = TUNED_HUNTER_PACES[hunter];
    // Permanent Bloodlust escalation: every relic tightens the hunt (up to 18% faster at 5 relics).
    const scale = pacePct * Math.max(0.82, 1 - run.relics * 0.04);
    return {
      base: Math.max(95, Math.round(baseStats.pace * scale)),
      enraged: Math.max(85, Math.round(baseStats.rage * scale)),
    };
  }
  const stats = hunter ? HUNTER_KITS[hunter] : null;
  const base = stats?.pace ?? run.rules.MONSTER_BASE_TICK_MS;
  const enraged = stats?.rage ?? run.rules.MONSTER_ENRAGE_TICK_MS;
  if (pacePct === 1) return { base, enraged };
  return {
    base: Math.max(95, Math.round(base * pacePct)),
    enraged: Math.max(85, Math.round(enraged * pacePct)),
  };
}
