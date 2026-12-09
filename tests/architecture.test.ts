import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import type { DailyResponse } from '../src/shared/api.ts';
import {
  breachLanding,
  consumeFrostWard,
  HUNTER_ATTACK_STRATEGIES,
  isWalkable,
  maxSkillCharges,
  RELIC_STRATEGIES,
  RUNNER_STRATEGIES,
  SKILL_RECHARGE_MS,
} from '../src/shared/arsenal.ts';
import {
  dateKeyAt,
  DAY_MS,
  DELTAS,
  DIRECTIONS,
  rulesForDate,
} from '../src/shared/constants.ts';
import {
  activateAbility,
  advanceRun,
  createRun,
  moveRun,
  replayActions,
  TILE_EVENT_HANDLERS,
  type RunAction,
} from '../src/shared/engine.ts';
import * as grid from '../src/shared/grid.ts';
import { HUNTER_PURSUIT_STRATEGIES } from '../src/shared/hunter.ts';
import {
  hunterPaces,
  HUNTERS,
  RUNNERS,
} from '../src/shared/loadout.ts';
import * as mazeModule from '../src/shared/maze.ts';
import { deriveHudState } from '../src/client/hud-model.ts';
import {
  decayTraumaLevel,
  stepZoomPunch,
  trimVfxPool,
  VFX_CAPS,
} from '../src/client/renderer/model.ts';
import {
  loadReducedMotion,
  saveReducedMotion,
} from '../src/client/storage.ts';
import { gameRoutes } from '../src/server/routes/game.ts';
import { settle } from '../src/server/game/settlement.ts';
import { start } from '../src/server/game/daily.ts';
import { MemoryRedis } from './fixtures/server.ts';

function stubDaily(dateKey: string): DailyResponse {
  return {
    dateKey,
    dailyStats: { attempts: 0, escapes: 0 },
    leaderboard: [],
    user: {
      username: 'tester',
      streak: 0,
      bestStreak: 0,
      bestScoreToday: 0,
      hasStartedFirstRunToday: false,
      hasFinishedFirstRunToday: false,
      firstRunOutcome: null,
    },
  };
}

test('public routes without canPlay allow guests and signed-in users', async () => {
  const dateKey = '2026-12-03';
  const store = new MemoryRedis();
  let identity: { userId: string; username: string } | null = null;
  const app = new Hono().route(
    '/api',
    gameRoutes({
      store,
      now: () => Date.parse(dateKey) + 60_000,
      identity: async () => identity,
    })
  );

  const guestDaily = await app.request('/api/daily');
  assert.equal(guestDaily.status, 200);
  assert.equal((await guestDaily.json()).user.username, null);

  const practice = await app.request('/api/run/start', {
    method: 'POST',
    body: JSON.stringify({
      dateKey,
      clientRunId: 'guest1',
      runner: 'knight',
    }),
  });
  assert.equal(practice.status, 200);
  const practiceBody = await practice.json();
  assert.equal(practiceBody.mode, 'practice');
  assert.equal(practiceBody.runId, null);

  identity = { userId: 'u_judge', username: 'judge' };
  const userDaily = await app.request('/api/daily');
  assert.equal(userDaily.status, 200);
  assert.equal((await userDaily.json()).user.username, 'judge');
});

test('deriveHudState hides Frost Ward badge after consumption while keeping passive boons', () => {
  const dateKey = '2026-12-03';
  const maze = mazeModule.generateMaze(dateKey);
  const run = createRun(maze, undefined, 'knight');
  const daily = stubDaily(dateKey);
  assert.ok(run.kit);

  run.kit.boon = 'frostward';
  run.kit.frostWard = true;
  const activeHud = deriveHudState(run, daily, null, 'playing', null);
  assert.equal(activeHud.boonBadge, 'Frost Aegis');

  assert.equal(consumeFrostWard(run), true);
  assert.equal(run.kit.frostWard, false);
  const spentHud = deriveHudState(run, daily, null, 'playing', null);
  assert.equal(spentHud.boonBadge, null);

  run.kit.boon = 'torch';
  const torchHud = deriveHudState(run, daily, null, 'playing', null);
  assert.equal(torchHud.boonBadge, 'Solar +1');
});

test('breached-wall deaths keep run.visited and walkable exit distance clean', async () => {
  const dateKey = '2026-12-03';
  const maze = mazeModule.generateMaze(dateKey);
  const run = createRun(maze, undefined, 'delver');
  const actions: readonly RunAction[] = [
    { direction: 'east', timeMs: 0 },
    { direction: 'east', timeMs: 450 },
    { direction: 'east', timeMs: 600 },
    { direction: 'west', timeMs: 900 },
    { ability: 'skill', timeMs: 1050 },
    { direction: 'south', timeMs: 1200 },
    { direction: 'east', timeMs: 1350 },
    { direction: 'west', timeMs: 1500 },
  ];
  assert.equal(replayActions(run, actions), true);
  advanceRun(run, 3500);
  assert.equal(run.status, 'caught');

  const wallKey = grid.coordKey(run.player);
  assert.equal(wallKey, '4,2');
  assert.equal(grid.isPath(maze, run.player), false);
  assert.equal(run.kit!.breachedWalls.has(wallKey), true);
  assert.equal(run.visited.has(wallKey), false);
  assert.equal(isWalkable(run, run.player), true);
  assert.equal(
    Boolean(
      breachLanding(run, { x: 3, y: 2 }, 'east')
    ),
    false
  );

  const distFromWall = grid
    .searchPaths(run.player, (cell) => isWalkable(run, cell), maze.exit)
    .distances.get(grid.coordKey(maze.exit));
  assert.ok(typeof distFromWall === 'number' && distFromWall >= 0);

  const store = new MemoryRedis();
  const deps = {
    store,
    now: () => Date.parse(dateKey) + 60_000,
    identity: async () => ({ userId: 'u_delver', username: 'delver1' }),
  };
  const started = await start(deps, {
    dateKey,
    clientRunId: 'delver-wall',
    runner: 'delver',
  });
  const receipt = await settle(deps, {
    outcome: 'caught',
    request: {
      dateKey,
      runId: started.runId!,
      steps: run.moves.length,
      relics: run.relics,
      timeMs: run.timeMs,
      x: run.player.x,
      y: run.player.y,
      actions: run.actions,
    },
  });
  assert.equal(receipt.outcome, 'caught');
});

test('strategy registries cover all domain variants and grid re-exports match maze module', () => {
  for (const runner of RUNNERS) {
    assert.equal(typeof RUNNER_STRATEGIES[runner].activate, 'function');
  }
  for (const hunter of HUNTERS) {
    assert.equal(
      typeof HUNTER_ATTACK_STRATEGIES[hunter].attackCells,
      'function'
    );
    assert.equal(
      typeof HUNTER_PURSUIT_STRATEGIES[hunter].cutoffMinDistance,
      'function'
    );
  }
  const tiers: readonly ('gold' | 'boon' | 'cursed')[] = [
    'gold',
    'boon',
    'cursed',
  ];
  for (const tier of tiers) {
    assert.equal(typeof RELIC_STRATEGIES[tier], 'function');
  }
  const events: readonly ('relic' | 'stun' | 'flare' | 'mud')[] = [
    'relic',
    'stun',
    'flare',
    'mud',
  ];
  for (const event of events) {
    assert.equal(typeof TILE_EVENT_HANDLERS[event], 'function');
  }
  assert.equal(mazeModule.coordKey, grid.coordKey);
  assert.equal(mazeModule.computeShadowcast, grid.computeShadowcast);
  assert.equal(mazeModule.searchPaths, grid.searchPaths);
});

test('trimVfxPool, decayTraumaLevel, and storage motion pref maintain bounds and safety', () => {
  const particles = Array.from({ length: 200 }, (_, i) => i);
  trimVfxPool(particles, VFX_CAPS.particles);
  assert.equal(particles.length, VFX_CAPS.particles);
  assert.equal(particles[0], 200 - VFX_CAPS.particles);

  const floats = Array.from({ length: 30 }, (_, i) => i);
  trimVfxPool(floats, VFX_CAPS.floats);
  assert.equal(floats.length, VFX_CAPS.floats);

  const rings = Array.from({ length: 24 }, (_, i) => i);
  trimVfxPool(rings, VFX_CAPS.rings);
  assert.equal(rings.length, VFX_CAPS.rings);

  const afterimages = Array.from({ length: 24 }, (_, i) => i);
  trimVfxPool(afterimages, VFX_CAPS.afterimages);
  assert.equal(afterimages.length, VFX_CAPS.afterimages);

  // A 10s frame gap must clamp dt to 0.1s (0.85 - 0.26 = 0.59) instead of draining to 0.
  const decayed = decayTraumaLevel(0.85, 1000, 11_000);
  assert.ok(Math.abs(decayed - 0.59) < 1e-9);
  assert.equal(decayTraumaLevel(0.5, 0, 5000), 0.5);

  saveReducedMotion(true);
  assert.equal(loadReducedMotion(), false);
});

test('stepZoomPunch clamps long frame gaps and snaps sub-threshold values cleanly', () => {
  assert.equal(stepZoomPunch(0.06, 0, 1000), 0.06);
  assert.equal(stepZoomPunch(0.0005, 1000, 1016), 0);
  const clamped = stepZoomPunch(0.08, 1000, 11_000);
  const expected = 0.08 * Math.exp(-0.1 * 14);
  assert.ok(Math.abs(clamped - expected) < 1e-9);
});

test('2026-12-08 edition tightens hunter chase paces and pressure without mutating 2026-12-03', () => {
  const apexRules = rulesForDate('2026-12-03');
  const nextRules = rulesForDate('2026-12-08');
  assert.equal(apexRules.HUNTER_PACE_PERCENT, 100);
  assert.equal(apexRules.HUNTER_PRESSURE_BEATS, 6);
  assert.equal(nextRules.HUNTER_PACE_PERCENT, 64);
  assert.equal(nextRules.HUNTER_PRESSURE_BEATS, 10);
  assert.equal(nextRules.MONSTER_ENRAGE_DURATION_MS, 5000);
  assert.equal(nextRules.SMART_LOOT_PLACEMENT, 1);

  const expectedApex = {
    wolf: { base: 295, enraged: 235 },
    lion: { base: 355, enraged: 285 },
    tiger: { base: 325, enraged: 260 },
  };
  for (const [hunter, expected] of Object.entries(expectedApex)) {
    const legacy = createRun(mazeModule.generateMaze('2026-12-03'), apexRules, 'knight');
    legacy.kit!.cast.hunter = HUNTERS.find((h) => h === hunter)!;
    assert.deepEqual(hunterPaces(legacy), expected);

    const fast = createRun(mazeModule.generateMaze('2026-12-08'), nextRules, 'knight');
    fast.kit!.cast.hunter = HUNTERS.find((h) => h === hunter)!;
    const fastPaces = hunterPaces(fast);
    assert.ok(fastPaces.base < expected.base * 0.72);
    assert.ok(fastPaces.enraged < expected.enraged * 0.72);
  }
});

test('2026-12-08 smart loot placement enforces spatial spread and invariants across 84 seeds', () => {
  const first = Date.parse('2026-12-08');
  let relicPairSum = 0;
  let relicPairCount = 0;
  for (let day = 0; day < 84; day++) {
    const key = dateKeyAt(first + day * DAY_MS);
    const rules = rulesForDate(key);
    assert.equal(rules.SMART_LOOT_PLACEMENT, 1);
    const maze = mazeModule.generateMaze(key, rules);
    const passable = (c: { x: number; y: number }) => grid.isPath(maze, c);
    const fs = grid.searchPaths(maze.start, passable);
    const optimal = fs.distances.get(grid.coordKey(maze.exit))!;
    const fe = grid.searchPaths(maze.exit, passable).distances;

    const cells = maze.grid.flat();
    const relics = cells.filter((c) => c.event === 'relic');
    const flares = cells.filter((c) => c.event === 'flare');
    const stuns = cells.filter((c) => c.event === 'stun');
    const muds = cells.filter((c) => c.event === 'mud');
    assert.equal(relics.length, rules.RELIC_COUNT, key);
    assert.equal(flares.length, rules.FLARE_COUNT, key);
    assert.equal(stuns.length, rules.STUN_COUNT, key);
    assert.equal(muds.length, rules.MUD_COUNT, key);

    const offRoute = relics.filter(
      (c) => fs.distances.get(grid.coordKey(c))! + fe.get(grid.coordKey(c))! > optimal
    );
    assert.ok(offRoute.length >= rules.MIN_OFF_ROUTE_RELICS, key);

    for (let i = 0; i < relics.length; i++) {
      const dists = grid.searchPaths(relics[i]!, passable).distances;
      for (let j = i + 1; j < relics.length; j++) {
        const d = dists.get(grid.coordKey(relics[j]!))!;
        assert.ok(d >= 4, `${key}: relic pair too close (${d})`);
        relicPairSum += d;
        relicPairCount++;
      }
    }
    const stunDist = grid
      .searchPaths(stuns[0]!, passable)
      .distances.get(grid.coordKey(stuns[1]!))!;
    assert.ok(stunDist >= 7, `${key}: stun pair too close (${stunDist})`);

    assert.equal(
      grid
        .routeTo(maze.exit, fs.previous)
        .some((c) => maze.grid[c.y]![c.x]!.event === 'mud'),
      false,
      key
    );
  }
  assert.ok(relicPairSum / relicPairCount >= 10);
});

test('2026-12-08 TACTICAL_REDESIGN enforces 1-charge Knight/Delver skills, cracked walls, Q/E gating, and 2-way mud', () => {
  assert.deepEqual(RUNNERS, ['knight', 'delver']);
  const rules = rulesForDate('2026-12-08');
  assert.equal(rules.TACTICAL_REDESIGN, 1);
  assert.equal(rules.ACTION_OVERHAUL, 0);

  const corridor = (
    events: Record<number, import('../src/shared/types.ts').EventType>,
    crackedWalls: readonly string[] = []
  ): import('../src/shared/types.ts').DailyMaze => {
    const grid = Array.from({ length: 5 }, (_, y) =>
      Array.from({ length: 11 }, (_, x): import('../src/shared/types.ts').MazeCell => ({
        x,
        y,
        kind:
          y === 1 && x >= 1 && x <= 9
            ? 'path'
            : y === 2 && x === 5
              ? 'wall'
              : y === 3 && x >= 1 && x <= 9
                ? 'path'
                : 'wall',
        event: y === 1 ? (events[x] ?? 'none') : 'none',
      }))
    );
    return {
      dateKey: '2026-12-08',
      size: 11,
      grid,
      start: { x: 1, y: 1 },
      exit: { x: 9, y: 1 },
      optimalSteps: 8,
      totalRelics: 5,
      crackedWalls,
    };
  };

  // 1. Knight Shield Bash: fires on any hunter <= 3 walk steps (charging or mid-chase), knocks back 2, stuns 1.2s, guards 1.2s, 1 charge max.
  const knightMaze = corridor({ 6: 'mud', 9: 'exit' });
  const kRun = createRun(knightMaze, rules, 'knight');
  assert.equal(maxSkillCharges(kRun), 1);
  assert.equal(kRun.kit!.charges, 1);
  kRun.status = 'playing';
  kRun.player = { x: 3, y: 1 };
  // Out of range (walk distance 5 > 3) -> Bash does not fire and preserves charge.
  kRun.monster = { x: 8, y: 1 };
  assert.equal(activateAbility(kRun, 'skill', 80), false);
  assert.equal(kRun.kit!.charges, 1);
  // Within 3 walk steps without pending attack -> Bash still fires, knocks onto mud, stuns, and raises guard.
  kRun.monster = { x: 4, y: 1 };
  kRun.kit!.attack = null;
  assert.equal(activateAbility(kRun, 'skill', 100), true);
  assert.equal(kRun.kit!.charges, 0);
  assert.equal(kRun.consumed.has('6,1'), true); // Hunter knocked onto mud & bogged!
  assert.deepEqual(kRun.monster, { x: 6, y: 1 });
  assert.equal(kRun.kit!.hunterBogged, true);
  assert.ok(kRun.stunUntil >= 1300);
  assert.ok(kRun.kit!.guardUntil >= 1300);
  // Also interrupts an active hunter attack cleanly when charging.
  const kRunCharge = createRun(knightMaze, rules, 'knight');
  kRunCharge.status = 'playing';
  kRunCharge.player = { x: 3, y: 1 };
  kRunCharge.monster = { x: 4, y: 1 };
  kRunCharge.kit!.attack = {
    kind: 'wolf',
    cells: [
      { x: 3, y: 1 },
      { x: 4, y: 1 },
    ],
  };
  assert.equal(activateAbility(kRunCharge, 'skill', 100), true);
  assert.equal(kRunCharge.kit!.attack, null);
  assert.equal(kRunCharge.kit!.charges, 0);

  // 2. Delver Drill Wall: drills adjacent cracked wall straight to opposite corridor & leaves breach open.
  const wallMaze = corridor({ 9: 'exit' }, ['5,2']);
  const dRun = createRun(wallMaze, rules, 'delver');
  dRun.status = 'playing';
  dRun.player = { x: 5, y: 1 };
  dRun.kit!.lastDir = 'east'; // Facing parallel still drills adjacent cracked wall!
  assert.equal(activateAbility(dRun, 'skill', 100), true);
  assert.equal(dRun.kit!.breachedWalls.has('5,2'), true);
  assert.equal(dRun.kit!.drilledWall, true);
  assert.deepEqual(dRun.player, { x: 5, y: 3 });

  // 3. Solar Flare [Q] burns first mud <= 2 ahead; Shock Bomb [E] stuns visible hunter <= 4 for 1s without refunding skill.
  const toolRun = createRun(corridor({ 4: 'mud', 9: 'exit' }), rules, 'knight');
  toolRun.status = 'playing';
  toolRun.player = { x: 2, y: 1 };
  toolRun.kit!.lastDir = 'east';
  toolRun.monster = { x: 5, y: 1 };
  toolRun.kit!.flare = true;
  toolRun.kit!.flash = true;
  assert.equal(activateAbility(toolRun, 'flare', 100), true);
  assert.equal(toolRun.consumed.has('4,1'), true);
  assert.equal(toolRun.kit!.burnedMud, true);
  assert.equal(activateAbility(toolRun, 'flash', 200), true);
  assert.equal(toolRun.stunUntil, 1200);
  assert.equal(toolRun.kit!.usedFlash, true);

  // 4. No automatic recharge in TACTICAL_REDESIGN & full replay parity.
  const rJump = createRun(wallMaze, rules, 'delver');
  const rStep = createRun(wallMaze, rules, 'delver');
  const seq: RunAction[] = [
    { direction: 'east', timeMs: 0 },
    { direction: 'east', timeMs: 200 },
    { direction: 'east', timeMs: 400 },
    { direction: 'east', timeMs: 600 },
    { ability: 'skill', timeMs: 700 },
  ];
  assert.equal(replayActions(rJump, seq), true);
  assert.equal(replayActions(rStep, seq), true);
  advanceRun(rJump, 700 + SKILL_RECHARGE_MS * 2);
  for (let t = 716; t <= 700 + SKILL_RECHARGE_MS * 2; t += 16) {
    advanceRun(rStep, t);
  }
  advanceRun(rStep, 700 + SKILL_RECHARGE_MS * 2);
  assert.equal(rJump.kit!.charges, 0);
  assert.equal(rStep.kit!.charges, 0);
  assert.deepEqual(rJump.kit, rStep.kit);
});
