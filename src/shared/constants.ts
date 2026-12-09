import type { Coord, Direction } from './types.ts';

export const SECOND_MS = 1000;
export const DAY_MS = 86_400_000;
export const GRACE_MS = 10 * 60 * SECOND_MS;
export const DAILY_RETENTION_MS = 30 * DAY_MS;

export const DIRECTIONS: readonly Direction[] = [
  'north',
  'east',
  'south',
  'west',
];
export const DELTAS: Readonly<Record<Direction, Coord>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

export const COLORS = Object.freeze({
  background: '#050608',
  wall: '#0B0D12',
  path: '#0F1218',
  wallTexture: '#181C24',
  trail: '#1A202C',
  player: '#E2F1FF',
  monster: '#FF2A4B',
  frozen: '#38BDF8',
  relic: '#F59E0B',
  mud: '#A855F7',
  crack: '#EF4444',
  tool: '#22D3EE',
  exit: '#10B981',
});

export const DEFAULT_RULES = Object.freeze({
  MAZE_SIZE: 15,
  VIEWPORT_TILES: 9,
  LOOP_BRAID_RATIO: 0.18,
  GROWING_TREE_RANDOM_PERCENT: 0,
  MAZE_ROOMS: 0,
  LOADOUT_ENABLED: 0,
  TORCH_RADIUS_TILES: 1,
  EXIT_RELIC_GOAL: 0,
  CHASE_REBALANCE: 0,
  ESCALATING_RELIC_STEP: 0,
  APEX_EDITION: 0,
  ACTION_OVERHAUL: 0,
  TACTICAL_REDESIGN: 0,
  HUNTER_SIGHT_TILES: 0,
  HUNTER_HEARING_TILES: 0,
  HUNTER_PRESSURE_BEATS: 0,
  HUNTER_PACE_PERCENT: 100,
  SMART_LOOT_PLACEMENT: 0,
  EXIT_MIN_DIST: 14,
  EXIT_MAX_DIST: 18,
  RELIC_COUNT: 5,
  MUD_COUNT: 4,
  FLARE_COUNT: 3,
  STUN_COUNT: 2,
  MIN_OFF_ROUTE_RELICS: 3,
  MONSTER_SPAWN_STEP: 4,
  MONSTER_BASE_TICK_MS: 900,
  MONSTER_ENRAGE_TICK_MS: 650,
  MONSTER_ENRAGE_DURATION_MS: 4000,
  STUN_DURATION_MS: 2500,
  FLARE_DURATION_MS: 3000,
  MUD_LOCK_MS: 800,
  MOVE_COOLDOWN_MS: 110,
  FLARE_RADIUS_TILES: 3,
  MUD_EXTRA_STEPS: 1,
  HEARTBEAT_WARN_DIST: 3,
  LEADERBOARD_LIMIT: 5,
  BASE_SCORE: 1000,
  RELIC_SCORE: 150,
  MAX_SPEED_SCORE: 600,
  SPEED_SCORE_STEP_MS: 100,
  FIRST_RUN_BONUS: 200,
  HUD_HEIGHT_PX: 40,
  SWIPE_THRESHOLD_PX: 24,
  MOVE_ANIMATION_MS: 100,
  SHAKE_MS: 250,
});

export type Rules = Readonly<{ [K in keyof typeof DEFAULT_RULES]: number }>;
export type RuleEdition = Readonly<{ effectiveDate: string; rules: Rules }>;

export const dateKeyAt = (time: number | string) =>
  new Date(time).toISOString().slice(0, 10);

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const midnight = Date.parse(value);
  return Number.isFinite(midnight) && dateKeyAt(midnight) === value;
}

export function defineRules(overrides: Partial<Rules> = {}): Rules {
  const rules = { ...DEFAULT_RULES, ...overrides };
  const {
    MAZE_SIZE,
    VIEWPORT_TILES,
    LOOP_BRAID_RATIO,
    EXIT_MIN_DIST,
    EXIT_MAX_DIST,
    RELIC_COUNT,
    MUD_COUNT,
    FLARE_COUNT,
    STUN_COUNT,
    MIN_OFF_ROUTE_RELICS,
  } = rules;
  for (const [key, value] of Object.entries(rules)) {
    const fractional = key === 'LOOP_BRAID_RATIO';
    if (
      !Number.isFinite(value) ||
      value < 0 ||
      (!fractional && !Number.isSafeInteger(value))
    ) {
      throw new RangeError(`Invalid balance parameter: ${key}`);
    }
  }
  if (
    MAZE_SIZE < 5 ||
    MAZE_SIZE % 2 === 0 ||
    VIEWPORT_TILES < 3 ||
    VIEWPORT_TILES % 2 === 0
  ) {
    throw new RangeError('Maze and viewport sizes must be odd');
  }
  const nodesPerSide = (MAZE_SIZE - 1) / 2;
  const treePaths = 2 * nodesPerSide ** 2 - 1;
  if (RELIC_COUNT + MUD_COUNT + FLARE_COUNT + STUN_COUNT > treePaths - 4) {
    throw new RangeError('Maze has insufficient space for events');
  }
  if (
    MIN_OFF_ROUTE_RELICS > RELIC_COUNT ||
    LOOP_BRAID_RATIO > 1 ||
    rules.GROWING_TREE_RANDOM_PERCENT > 100 ||
    rules.LOADOUT_ENABLED > 1 ||
    rules.TORCH_RADIUS_TILES < 1 ||
    rules.EXIT_RELIC_GOAL > RELIC_COUNT ||
    rules.CHASE_REBALANCE > 1 ||
    rules.APEX_EDITION > 1 ||
    rules.ACTION_OVERHAUL > 1 ||
    rules.TACTICAL_REDESIGN > 1 ||
    rules.SMART_LOOT_PLACEMENT > 1 ||
    rules.HUNTER_PACE_PERCENT < 40 ||
    rules.HUNTER_PACE_PERCENT > 200 ||
    (rules.MAZE_ROOMS > 0 && MAZE_SIZE < 13) ||
    (rules.HUNTER_SIGHT_TILES > 0 && rules.HUNTER_PRESSURE_BEATS < 2) ||
    EXIT_MIN_DIST < 1 ||
    EXIT_MAX_DIST < EXIT_MIN_DIST ||
    rules.MONSTER_SPAWN_STEP < 4 ||
    rules.MONSTER_BASE_TICK_MS < 1 ||
    rules.MONSTER_ENRAGE_TICK_MS < 1 ||
    rules.MOVE_COOLDOWN_MS < 1 ||
    rules.SPEED_SCORE_STEP_MS < 1
  ) {
    throw new RangeError('Invalid balance limits');
  }
  return Object.freeze(rules);
}

// Keep prior editions here so ongoing runs retain their original map and timing.
const ROOM_RULES = defineRules({
  MAZE_SIZE: 17,
  MAZE_ROOMS: 3,
  LOOP_BRAID_RATIO: 0.22,
  EXIT_MIN_DIST: 19,
  EXIT_MAX_DIST: 24,
  HUNTER_SIGHT_TILES: 8,
  HUNTER_HEARING_TILES: 5,
  HUNTER_PRESSURE_BEATS: 5,
  MONSTER_BASE_TICK_MS: 650,
  MONSTER_ENRAGE_TICK_MS: 480,
});

const TUNED_RULES = defineRules({
  ...ROOM_RULES,
  LOADOUT_ENABLED: 1,
  TORCH_RADIUS_TILES: 3,
  FLARE_RADIUS_TILES: 6,
  FLARE_DURATION_MS: 4500,
  EXIT_RELIC_GOAL: 2,
  CHASE_REBALANCE: 1,
  ESCALATING_RELIC_STEP: 50,
  MOVE_COOLDOWN_MS: 135,
  MONSTER_BASE_TICK_MS: 325,
  MONSTER_ENRAGE_TICK_MS: 260,
  MONSTER_ENRAGE_DURATION_MS: 4000,
  STUN_DURATION_MS: 2800,
  MUD_LOCK_MS: 700,
  HEARTBEAT_WARN_DIST: 4,
  HUNTER_PRESSURE_BEATS: 6,
});

const EDITIONS: readonly RuleEdition[] = [
  {
    effectiveDate: '2026-11-29',
    rules: defineRules({ GROWING_TREE_RANDOM_PERCENT: 40 }),
  },
  {
    effectiveDate: '2026-11-30',
    rules: ROOM_RULES,
  },
  {
    effectiveDate: '2026-12-01',
    rules: defineRules({ ...ROOM_RULES, LOADOUT_ENABLED: 1 }),
  },
  {
    effectiveDate: '2026-12-02',
    rules: TUNED_RULES,
  },
  {
    effectiveDate: '2026-12-03',
    rules: defineRules({ ...TUNED_RULES, APEX_EDITION: 1 }),
  },
  {
    effectiveDate: '2026-12-08',
    rules: defineRules({
      ...TUNED_RULES,
      APEX_EDITION: 1,
      TACTICAL_REDESIGN: 1,
      ACTION_OVERHAUL: 0,
      HUNTER_PACE_PERCENT: 64,
      HUNTER_PRESSURE_BEATS: 10,
      MONSTER_ENRAGE_DURATION_MS: 5000,
      FLARE_DURATION_MS: 4500,
      FLARE_RADIUS_TILES: 6,
      STUN_DURATION_MS: 1000,
      MUD_LOCK_MS: 450,
      SMART_LOOT_PLACEMENT: 1,
    }),
  },
];

export function rulesForDate(
  dateKey: string,
  editions: readonly RuleEdition[] = EDITIONS
): Rules {
  if (!isDateKey(dateKey)) throw new RangeError('Invalid UTC date');
  let selected: RuleEdition | undefined;
  for (const edition of editions) {
    if (
      edition.effectiveDate <= dateKey &&
      (!selected || edition.effectiveDate > selected.effectiveDate)
    ) {
      selected = edition;
    }
  }
  return selected?.rules ?? DEFAULT_RULES;
}
