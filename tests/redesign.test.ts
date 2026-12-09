import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abilityReady, blockHit, flareRadius, isWalkable } from '../src/shared/arsenal.ts';
import { dateKeyAt, DAY_MS, rulesForDate } from '../src/shared/constants.ts';
import {
  activateAbility,
  advanceRun,
  createRun,
  moveRun,
  replayActions,
} from '../src/shared/engine.ts';
import { dailyHunter } from '../src/shared/loadout.ts';
import {
  coordKey,
  generateMaze,
  isPath,
  routeTo,
  searchPaths,
} from '../src/shared/maze.ts';
import type { DailyMaze, MazeCell } from '../src/shared/types.ts';
import { start } from '../src/server/game/daily.ts';
import { settle } from '../src/server/game/settlement.ts';
import { MemoryRedis } from './fixtures/server.ts';

function buildCorridorMaze(
  dateKey: string,
  gridRows: readonly string[],
  events: Record<string, import('../src/shared/types.ts').EventType> = {},
  crackedWalls: readonly string[] = []
): DailyMaze {
  const grid: MazeCell[][] = gridRows.map((row, y) =>
    Array.from(row, (ch, x) => ({
      x,
      y,
      kind: ch === '.' ? 'path' : 'wall',
      event: events[`${x},${y}`] ?? 'none',
    }))
  );
  return {
    dateKey,
    size: gridRows.length,
    grid,
    start: { x: 1, y: 1 },
    exit: { x: gridRows[0]!.length - 2, y: 1 },
    optimalSteps: 8,
    totalRelics: 5,
    crackedWalls,
  };
}

test('2026-12-08 sample maze enforces entrance signs, full-slot pickup reuse, Q front mud burn, and Delver drill', () => {
  const dateKey = '2026-12-08';
  const maze = generateMaze(dateKey);
  assert.deepEqual(maze.signs, { '2,1': 'lantern', '1,2': 'mud' });
  assert.ok(maze.crackedWalls?.includes('4,3'));
  assert.equal(maze.relicTiers, undefined);

  // Route 1: East supply pickup at (5,1) stays on ground while Flare slot is full, then picks up after use!
  const eastRun = createRun(maze, undefined, 'knight');
  assert.equal(flareRadius(eastRun), 6);
  let t = 0;
  for (const dir of ['east', 'east', 'east', 'east'] as const) {
    assert.equal(moveRun(eastRun, dir, t), true);
    t += 135;
  }
  assert.deepEqual(eastRun.player, { x: 5, y: 1 });
  assert.equal(eastRun.consumed.has('5,1'), false);
  assert.equal(eastRun.kit!.flare, true);
  assert.equal(moveRun(eastRun, 'west', t), true);
  t += 135;
  assert.equal(activateAbility(eastRun, 'flare', t), true);
  assert.equal(eastRun.kit!.flare, false);
  t += 10;
  assert.equal(moveRun(eastRun, 'east', t), true);
  assert.equal(eastRun.consumed.has('5,1'), true);
  assert.equal(eastRun.kit!.flare, true);

  // Route 2: South fork at (1,3) — burn (1,5) mud with Q (5 steps to relic at (2,7)) vs 7-step stone corridor detour.
  const qRun = createRun(maze, undefined, 'knight');
  t = 0;
  for (const dir of ['south', 'south'] as const) {
    assert.equal(moveRun(qRun, dir, t), true);
    t += 135;
  }
  assert.deepEqual(qRun.player, { x: 1, y: 3 });
  assert.equal(qRun.kit!.lastDir, 'south');
  assert.equal(activateAbility(qRun, 'flare', t), true);
  assert.equal(qRun.consumed.has('1,5'), true);
  assert.equal(qRun.kit!.burnedMud, true);
  t += 20;
  for (const dir of ['south', 'south', 'south', 'south', 'east'] as const) {
    assert.equal(moveRun(qRun, dir, t), true);
    t += 135;
  }
  assert.deepEqual(qRun.player, { x: 2, y: 7 });
  assert.equal(qRun.relics, 1);
  assert.equal(qRun.moves.length, 7); // 2 to (1,3) + 5 steps straight south-east!

  // Clean corridor detour preserves Q Flare & reaches same (2,7) relic in 7 steps from (1,3) (9 total).
  const detourRun = createRun(maze, undefined, 'knight');
  t = 0;
  for (const dir of [
    'south',
    'south',
    'east',
    'east',
    'south',
    'south',
    'west',
    'south',
    'south',
  ] as const) {
    assert.equal(moveRun(detourRun, dir, t), true);
    t += 135;
  }
  assert.deepEqual(detourRun.player, { x: 2, y: 7 });
  assert.equal(detourRun.relics, 1);
  assert.equal(detourRun.kit!.flare, true);
  assert.equal(detourRun.moves.length, 9);

  // Route 3: Delver at (3,3) drills cracked wall (4,3) -> (5,3) cleanly without turning first,
  // and preserves charge if hunter blocks landing (5,3).
  const blocked = createRun(maze, undefined, 'delver');
  t = 0;
  for (const dir of ['south', 'south', 'east', 'east'] as const) {
    assert.equal(moveRun(blocked, dir, t), true);
    t += 135;
  }
  assert.deepEqual(blocked.player, { x: 3, y: 3 });
  blocked.monster = { x: 5, y: 3 };
  assert.equal(activateAbility(blocked, 'skill', t), false);
  assert.equal(blocked.kit!.charges, 1);
  assert.equal(blocked.kit!.drilledWall, false);

  blocked.monster = { x: 1, y: 1 };
  assert.equal(activateAbility(blocked, 'skill', t + 20), true);
  assert.deepEqual(blocked.player, { x: 5, y: 3 });
  assert.equal(blocked.kit!.charges, 0);
  assert.equal(blocked.kit!.breachedWalls.has('4,3'), true);
  assert.equal(blocked.kit!.drilledWall, true);
});

test('Knight Bash & Flash [E] preserve ammo/charges out of range or sight, and never refund skill charges', () => {
  const grid = [
    '#########',
    '#....#..#',
    '#.###.#.#',
    '#.......#',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
  ];
  const maze = buildCorridorMaze('2026-12-08', grid);
  const run = createRun(maze, undefined, 'knight');
  run.status = 'playing';
  run.player = { x: 1, y: 1 };
  run.kit!.flash = true;

  // Hunter behind wall (x=6, y=1 -> walk distance 12 & hidden behind wall).
  run.monster = { x: 6, y: 1 };
  run.kit!.attack = { kind: 'wolf', cells: [{ x: 5, y: 1 }] };
  assert.equal(abilityReady(run, 'skill'), false);
  assert.equal(activateAbility(run, 'skill', 100), false);
  assert.equal(run.kit!.charges, 1);
  assert.equal(abilityReady(run, 'flash'), false);
  assert.equal(activateAbility(run, 'flash', 120), false);
  assert.equal(run.kit!.flash, true);

  // Move hunter within sight & 3 steps while charging: Flash works cleanly and does NOT refund spent Knight charge!
  run.monster = { x: 4, y: 1 };
  run.kit!.charges = 0;
  assert.equal(abilityReady(run, 'flash'), true);
  assert.equal(activateAbility(run, 'flash', 150), true);
  assert.equal(run.kit!.flash, false);
  assert.equal(run.kit!.charges, 0);
  assert.equal(run.stunUntil, 1150);
  assert.equal(run.kit!.usedFlash, true);
});

test('Knight Bash hits non-charging hunters around corners within 3 steps, and guard blocks without refunding charge', () => {
  const cornerGrid = [
    '#######',
    '#....##',
    '#.###.#',
    '#.....#',
    '#######',
  ];
  const maze = buildCorridorMaze('2026-12-08', cornerGrid);
  const run = createRun(maze, undefined, 'knight');
  run.status = 'playing';
  run.player = { x: 1, y: 2 };
  run.monster = { x: 2, y: 1 }; // Around wall at (2,2), walk distance = 2, no attack charge
  run.kit!.attack = null;

  assert.equal(abilityReady(run, 'skill'), true);
  assert.equal(activateAbility(run, 'skill', 100), true);
  assert.equal(run.kit!.charges, 0);
  assert.ok(run.stunUntil >= 1300);
  assert.ok(run.kit!.guardUntil >= 1300);

  // Trigger guard block while guardUntil is active: knocks back, stuns, and never refunds 1-charge limit.
  run.timeMs = 500;
  run.stunUntil = 0;
  run.player = { x: 1, y: 1 };
  run.monster = { x: 2, y: 1 };
  assert.equal(blockHit(run), true);
  assert.equal(run.kit!.guardUntil, 0);
  assert.equal(run.kit!.charges, 0);
  assert.ok(run.stunUntil >= 1700);
  assert.deepEqual(run.monster, { x: 4, y: 1 });
});

test('first hunter attack covering player holds 800ms reaction window across Wolf, Lion, and Tiger with step-out dodges', () => {
  const cases = [
    {
      dateKey: '2026-12-10',
      hunter: 'wolf' as const,
      grid: [
        '#########',
        '#.......#',
        '#..###..#',
        '#.......#',
        '#########',
        '#########',
        '#########',
        '#########',
        '#########',
      ],
      startMonster: { x: 1, y: 1 },
      playerPos: { x: 3, y: 1 },
      dodgeDir: 'east' as const,
      moves: ['east', 'east', 'east', 'south'] as const,
    },
    {
      dateKey: '2026-12-08',
      hunter: 'lion' as const,
      grid: [
        '###########',
        '#.........#',
        '#.........#',
        '#.........#',
        '###########',
        '###########',
        '###########',
        '###########',
        '###########',
        '###########',
        '###########',
      ],
      startMonster: { x: 1, y: 1 },
      playerPos: { x: 3, y: 1 },
      dodgeDir: 'south' as const,
      moves: ['east', 'east', 'south', 'south'] as const,
    },
    {
      dateKey: '2026-12-09',
      hunter: 'tiger' as const,
      grid: [
        '#########',
        '#.......#',
        '#.##....#',
        '#.......#',
        '#########',
        '#########',
        '#########',
        '#########',
        '#########',
      ],
      startMonster: { x: 1, y: 2 },
      playerPos: { x: 2, y: 1 },
      dodgeDir: 'east' as const,
      moves: ['east', 'east', 'south', 'east'] as const,
    },
  ];

  for (const cfg of cases) {
    assert.equal(dailyHunter(cfg.dateKey), cfg.hunter);
    const rules = rulesForDate(cfg.dateKey);
    const maze = buildCorridorMaze(cfg.dateKey, cfg.grid);

    const runJump = createRun(maze, rules, 'knight');
    const runStep = createRun(maze, rules, 'knight');
    for (const r of [runJump, runStep]) {
      r.status = 'playing';
      r.player = cfg.playerPos;
      r.monster = cfg.startMonster;
      r.moves.push({ direction: 'east', timeMs: 0 });
      r.kit!.turn = 1;
    }

    // Advance until first attack covering player triggers.
    let t = 0;
    while (t < 3000 && !runJump.kit!.attack) {
      t += 16;
      advanceRun(runJump, t);
      advanceRun(runStep, t);
    }
    assert.ok(runJump.kit!.attack, `${cfg.hunter} should trigger warning`);
    assert.notEqual(
      runJump.kit!.attackResolveAt,
      null,
      `${cfg.hunter} first player threat must arm 800ms resolveAt`
    );
    const resolveAt = runJump.kit!.attackResolveAt!;
    assert.equal(resolveAt - runJump.kit!.cue!.at, 800);

    // At +799ms attack is still active and unresolved; at +800ms it resolves identically.
    advanceRun(runJump, resolveAt - 1);
    for (let s = runStep.timeMs + 16; s < resolveAt - 1; s += 16) {
      advanceRun(runStep, s);
    }
    advanceRun(runStep, resolveAt - 1);
    assert.ok(runJump.kit!.attack, `${cfg.hunter} active at 799ms`);
    assert.ok(runStep.kit!.attack, `${cfg.hunter} step active at 799ms`);

    // Dodge out of danger zone cleanly before 800ms expires!
    const dodged = createRun(maze, rules, 'knight');
    dodged.status = 'playing';
    dodged.player = cfg.playerPos;
    dodged.monster = cfg.startMonster;
    dodged.moves.push({ direction: 'east', timeMs: 0 });
    dodged.kit!.turn = 1;
    let dt = 0;
    while (dt < 3000 && !dodged.kit!.attack) {
      dt += 16;
      advanceRun(dodged, dt);
    }
    assert.ok(dodged.kit!.attack);
    const dodgeAt = Math.max(dt + 135, dodged.timeMs);
    if (cfg.hunter === 'lion') {
      // Lion roar has radius 3: step away twice inside 800ms or flash stun.
      assert.equal(moveRun(dodged, 'east', dodgeAt), true);
      assert.equal(moveRun(dodged, 'east', dodgeAt + 135), true);
      assert.equal(moveRun(dodged, 'south', dodgeAt + 270), true);
    } else {
      assert.equal(moveRun(dodged, cfg.dodgeDir, dodgeAt), true);
    }
    advanceRun(dodged, dodged.kit!.attackResolveAt ?? dodgeAt + 800);
    assert.equal(dodged.status, 'playing', `${cfg.hunter} step-out dodge escapes`);

    // Resolve single-jump vs step-by-step on untouched players at exact 800ms.
    advanceRun(runJump, resolveAt);
    advanceRun(runStep, resolveAt);
    assert.equal(runJump.kit!.attack, null);
    assert.equal(runStep.kit!.attack, null);
    assert.equal(runJump.kit!.attackResolveAt, null);
    assert.deepEqual(runJump.monster, runStep.monster);
    assert.equal(runJump.status, runStep.status);
  }
});

test('180 consecutive daily redesign seeds preserve signs, cracked wall shortcuts, mud-free 2-relic route, and server replay parity', async () => {
  const base = Date.parse('2026-12-08');
  for (let day = 0; day < 180; day++) {
    const dk = dateKeyAt(base + day * DAY_MS);
    const maze = generateMaze(dk);
    assert.ok(maze.signs && Object.keys(maze.signs).length >= 2, dk);
    assert.ok(maze.crackedWalls && maze.crackedWalls.length >= 1, dk);
    assert.equal(maze.relicTiers, undefined, dk);

    const noMudPass = (c: { x: number; y: number }) =>
      isPath(maze, c) && maze.grid[c.y]![c.x]!.event !== 'mud';
    const reach = searchPaths(maze.start, noMudPass).distances;
    const freeRelics = maze.grid
      .flat()
      .filter((c) => c.event === 'relic' && reach.has(coordKey(c))).length;
    assert.ok(freeRelics >= 2 && reach.has(coordKey(maze.exit)), dk);
  }

  // Server start + complete replay parity with Delver cracked-wall escape on 2026-12-08.
  const dateKey = '2026-12-08';
  const app = fixtureForDate(dateKey);
  const api = app.client();
  const opened = await (
    await api('/run/start', 'POST', {
      dateKey,
      clientRunId: 'redesign-check',
      runner: 'delver',
    })
  ).json();
  const maze = generateMaze(dateKey);
  const run = createRun(maze, undefined, 'delver');
  // Collect 2 relics + reach exit along BFS shortest routes cleanly.
  const relics = maze.grid.flat().filter((c) => c.event === 'relic');
  let now = 0;
  for (const target of [relics[0]!, relics[1]!, maze.exit]) {
    const { previous } = searchPaths(
      run.player,
      (c) => isWalkable(run, c),
      target
    );
    const seg = routeTo(target, previous);
    for (let i = 1; i < seg.length; i++) {
      const from = seg[i - 1]!;
      const to = seg[i]!;
      const dir =
        to.x > from.x
          ? 'east'
          : to.x < from.x
            ? 'west'
            : to.y > from.y
              ? 'south'
              : 'north';
      now = Math.max(now, run.lockUntil);
      assert.equal(moveRun(run, dir, now), true);
      if (i === 2 && run.kit!.flash) {
        activateAbility(run, 'flash', now + 10);
      }
      now += 150;
    }
  }
  assert.equal(run.status, 'escaped');
  const cloned = createRun(maze, undefined, 'delver');
  assert.equal(replayActions(cloned, run.actions), true);
  advanceRun(cloned, run.timeMs);
  assert.equal(cloned.status, 'escaped');

  const res = await api('/complete', 'POST', {
    dateKey,
    runId: opened.runId,
    steps: run.moves.length,
    relics: run.relics,
    timeMs: run.timeMs,
    actions: run.actions,
  });
  assert.equal(res.status, 200);
});

function fixtureForDate(dateKey: string) {
  const store = new MemoryRedis();
  const user = { userId: 'u_redesign', username: 'Tactician' };
  const deps = {
    store,
    now: () => Date.parse(dateKey) + 60_000,
    identity: async () => user,
  };
  return {
    client:
      () =>
      async (path: string, _method: string, body: Record<string, unknown>) => {
        if (path === '/run/start') {
          const started = await start(deps, {
            dateKey: String(body.dateKey),
            clientRunId: String(body.clientRunId),
            ...(body.runner === 'knight' || body.runner === 'delver'
              ? { runner: body.runner }
              : {}),
          });
          return new Response(JSON.stringify(started), { status: 200 });
        }
        if (path === '/complete') {
          const receipt = await settle(deps, {
            outcome: 'escaped',
            request: {
              dateKey: String(body.dateKey),
              runId: String(body.runId),
              steps: Number(body.steps),
              relics: Number(body.relics),
              timeMs: Number(body.timeMs),
              actions: Array.isArray(body.actions) ? body.actions : undefined,
            },
          });
          return new Response(JSON.stringify(receipt), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      },
  };
}
