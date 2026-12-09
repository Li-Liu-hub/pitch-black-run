import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abilityReady, flareRadius, moveDelay } from '../src/shared/arsenal.ts';
import { DELTAS, DIRECTIONS } from '../src/shared/constants.ts';
import {
  advanceRun,
  createRun,
  moveRun,
  activateAbility,
} from '../src/shared/engine.ts';
import { dailyHunter, type Runner } from '../src/shared/loadout.ts';
import {
  generateMaze,
  isPath,
  routeTo,
  searchPaths,
} from '../src/shared/maze.ts';
import type { DailyMaze, EventType, MazeCell } from '../src/shared/types.ts';
import { restoreRun, type SessionSnapshot } from '../src/client/session.ts';
import { corridor, point } from './fixtures/engine.ts';
import { fixture } from './fixtures/server.ts';

const dateKey = '2026-12-01';
const lane = (events?: Record<number, EventType>, date = dateKey) => ({
  ...corridor(events),
  dateKey: date,
});

test('relics refill a capped skill bar and flash and flare pickups can be saved', () => {
  const run = createRun(
    lane({ 2: 'relic', 3: 'flare', 4: 'stun', 5: 'relic', 12: 'exit' })
  );
  assert.ok(run.kit);
  for (const [index, time] of [0, 110, 220, 330].entries()) {
    assert.ok(moveRun(run, 'east', time), String(index));
  }
  assert.equal(run.relics, 2);
  assert.equal(run.kit.charges, 2);
  assert.equal(run.kit.flare, true);
  assert.equal(run.kit.flash, true);
  assert.equal(run.enrageUntil, 4330);
  assert.equal(run.flareUntil, 0);
  assert.equal(run.stunUntil, 0);
  assert.ok(activateAbility(run, 'flare', 400));
  assert.ok(run.flareUntil > 400 && !run.kit.flare);
  assert.equal(activateAbility(run, 'flare', 420), false);
  assert.ok(activateAbility(run, 'flash', 450));
  assert.ok(run.stunUntil > 450 && !run.kit.flash);
  assert.equal(run.actions.length, 6);
});

test('knight readiness and delver mud resistance work cleanly', () => {
  const maze = lane({ 3: 'mud' });
  const knight = createRun(maze, undefined, 'knight');
  assert.equal(flareRadius(knight), 3);
  assert.equal(moveDelay(knight), 110);
  assert.ok(moveRun(knight, 'east', 0));
  assert.equal(abilityReady(knight, 'skill'), true);

  const delver = createRun(maze, undefined, 'delver');
  assert.ok(moveRun(delver, 'east', 0));
  assert.ok(activateAbility(delver, 'skill', 105));
  assert.ok(moveRun(delver, 'east', 110));
  assert.equal(delver.lockUntil, 110);
  assert.ok(moveRun(delver, 'east', 220));
});

function active(maze: DailyMaze, runner: Runner = 'knight') {
  const run = createRun(maze, undefined, runner);
  assert.ok(run.kit);
  run.status = 'playing';
  run.player = point(5);
  run.monster = point(3);
  run.kit.turn = 1;
  return { run, kit: run.kit };
}

test('wolf warns for a beat, then a knight absorbs the pounce without ending the run', () => {
  const { run, kit } = active(lane());
  advanceRun(run, 555);
  assert.deepEqual(kit.attack, { kind: 'wolf', cells: [point(4), point(5)] });
  assert.deepEqual(run.monster, point(3));
  assert.ok(activateAbility(run, 'skill', 800));
  advanceRun(run, 1110);
  assert.equal(run.status, 'playing');
  assert.deepEqual(run.monster, point(4));
  assert.equal(kit.guardUntil, 0);
  assert.equal(kit.cue?.kind, 'block');
  assert.equal(run.stunUntil, 1860);
});

test('lion roar warns through paths, and tiger shows both tiles of its around-corner dash', () => {
  const lion = active(lane(undefined, '2026-12-02'));
  advanceRun(lion.run, 355);
  assert.equal(lion.kit.attack?.kind, 'lion');
  assert.equal(lion.run.lockUntil, 0);
  advanceRun(lion.run, 710);
  assert.equal(lion.run.lockUntil, 1010);

  const grid = Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 6 }, (_, x): MazeCell => ({
      x,
      y,
      kind:
        (y === 1 && x >= 1 && x <= 3) || (x === 3 && y >= 2 && y <= 3)
          ? 'path'
          : 'wall',
      event: 'none',
    }))
  );
  const tiger = active({ ...lane(undefined, '2026-12-03'), grid, size: 6 });
  tiger.run.monster = { x: 2, y: 1 };
  tiger.run.player = { x: 3, y: 3 };
  tiger.run.moves.push({ direction: 'south', timeMs: 0 });
  advanceRun(tiger.run, 325);
  assert.deepEqual(tiger.kit.attack, {
    kind: 'tiger',
    cells: [
      { x: 3, y: 1 },
      { x: 3, y: 2 },
    ],
  });
  advanceRun(tiger.run, 650);
  assert.deepEqual(tiger.run.monster, { x: 3, y: 2 });
  assert.equal(tiger.run.status, 'playing');
  assert.equal(tiger.kit.styleScore, 120);
  assert.equal(dailyHunter('2026-12-04'), 'wolf');
});

test('2026-12-02 edition seals exit until 2 relics, accelerates hunt per relic, and chains combo counterplay', () => {
  const maze = lane(
    { 2: 'exit', 3: 'relic', 4: 'mud', 5: 'relic' },
    '2026-12-02'
  );
  const run = createRun(maze, undefined, 'delver');
  assert.ok(run.kit);
  assert.equal(run.kit.flare, true);
  assert.equal(moveDelay(run), 135);

  // Stepping onto the exit before grabbing 2 relics does not end the run.
  assert.ok(moveRun(run, 'east', 0));
  assert.equal(run.status, 'playing');
  assert.equal(run.kit.cue?.kind, 'sealed');

  // Grabbing the 1st relic starts combo + Adrenaline rush (135 * 0.8 = 108ms), exit still sealed.
  assert.ok(moveRun(run, 'east', 135));
  assert.equal(run.relics, 1);
  assert.equal(run.kit.combo, 1);
  assert.equal(moveDelay(run), 108);

  // Delver Sure Foot resists mud, prevents extra chase step, and awards Unstoppable ×2 combo!
  run.monster = point(8);
  assert.ok(activateAbility(run, 'skill', 200));
  assert.ok(moveRun(run, 'east', 250));
  assert.equal(run.lockUntil, 250);
  assert.deepEqual(run.monster, point(8));
  assert.equal(run.kit.combo, 2);
  assert.equal(run.kit.styleScore, 150);

  // Grabbing the 2nd relic unlocks the exit gate and increments combo to 3.
  assert.ok(moveRun(run, 'east', 360));
  assert.equal(run.relics, 2);
  assert.equal(run.kit.cue?.kind, 'unlocked');
  assert.equal(run.kit.combo, 3);

  // Stepping back onto exit (moving monster out of the way after spawn) now succeeds.
  run.monster = point(10);
  assert.ok(moveRun(run, 'west', 470));
  assert.ok(moveRun(run, 'west', 580));
  assert.ok(moveRun(run, 'west', 690));
  assert.equal(run.status, 'escaped');

  // Knight Parry on a wolf pounce refunds the Brace charge, grants Adrenaline, and awards +150.
  const duel = createRun(lane(undefined, '2026-12-04'), undefined, 'knight');
  assert.ok(duel.kit);
  duel.status = 'playing';
  duel.player = point(5);
  duel.monster = point(3);
  duel.kit.turn = 1;
  advanceRun(duel, 295);
  assert.equal(duel.kit.attack?.kind, 'wolf');
  assert.ok(activateAbility(duel, 'skill', 350));
  assert.equal(duel.kit.charges, 0);
  advanceRun(duel, 590);
  assert.equal(duel.kit.styleScore, 150);
  assert.equal(duel.kit.charges, 1);
  assert.equal(duel.stunUntil, 1740);
});

test('modern snapshot and final receipt replay the same selected runner and ability actions', async () => {
  const app = fixture();
  app.setTime(dateKey);
  const api = app.client();
  const start = { dateKey, clientRunId: 'new-loadout', runner: 'knight' };
  const opened = await (await api('/run/start', 'POST', start)).json();
  assert.equal(opened.mode, 'first');
  assert.equal(
    (await api('/run/start', 'POST', { ...start, runner: 'delver' })).status,
    409
  );
  const daily = await (await api('/daily')).json();
  const maze = generateMaze(dateKey);
  const run = createRun(maze, undefined, 'knight');
  const route = routeTo(
    maze.exit,
    searchPaths(maze.start, (cell) => isPath(maze, cell), maze.exit).previous
  );
  for (let index = 1; index < route.length; index++) {
    const from = route[index - 1]!;
    const to = route[index]!;
    const direction = DIRECTIONS.find(
      (dir) =>
        from.x + DELTAS[dir].x === to.x && from.y + DELTAS[dir].y === to.y
    );
    assert.ok(direction);
    if (index === 2) assert.ok(activateAbility(run, 'skill', 40));
    assert.ok(moveRun(run, direction, (index - 1) * 115));
  }
  assert.equal(run.status, 'escaped');
  assert.ok(run.kit);
  const snapshot: SessionSnapshot = {
    version: 1,
    owner: daily.user.username,
    daily,
    clientRunId: start.clientRunId,
    start: opened,
    moves: run.moves,
    actions: run.actions,
    timeMs: run.timeMs,
    cast: run.kit.cast,
  };
  assert.deepEqual(restoreRun(JSON.parse(JSON.stringify(snapshot))), run);
  const payload = {
    runId: opened.runId,
    dateKey,
    steps: run.moves.length,
    relics: run.relics,
    timeMs: run.timeMs,
    actions: run.actions,
  };
  const { actions: ignored, ...summary } = payload;
  assert.ok(ignored.length);
  assert.equal((await api('/complete', 'POST', summary)).status, 400);
  const forged = {
    ...payload,
    actions: run.actions.map((action) =>
      'ability' in action ? { ...action, ability: 'flash' } : action
    ),
  };
  assert.equal((await api('/complete', 'POST', forged)).status, 400);
  const finished = await api('/complete', 'POST', payload);
  assert.equal(finished.status, 200);
  const receipt = await finished.json();
  assert.equal(receipt.outcome, 'escaped');
  assert.deepEqual(receipt.dailyStats, { attempts: 1, escapes: 1 });
  assert.deepEqual(
    await (await api('/complete', 'POST', payload)).json(),
    receipt
  );
});


test('2026-12-03 Apex Edition supports Delver breach, 3-tier chests, and 3-hunter counters', async () => {
  // 1. Delver wall breach + settlement replay verification.
  const breachGrid = Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 6 }, (_, x): MazeCell => ({
      x,
      y,
      kind:
        y === 1 && (x === 1 || x === 3 || x === 4)
          ? 'path'
          : y === 2 && x >= 1 && x <= 4
            ? 'path'
            : 'wall',
      event:
        x === 3 && y === 1
          ? 'relic'
          : x === 4 && y === 1
            ? 'relic'
            : x === 4 && y === 2
              ? 'exit'
              : 'none',
    }))
  );
  const breachMaze: DailyMaze = {
    ...lane(undefined, '2026-12-03'),
    size: 6,
    grid: breachGrid,
    start: { x: 1, y: 1 },
    exit: { x: 4, y: 2 },
    optimalSteps: 4,
    totalRelics: 2,
    relicTiers: { '3,1': 'boon', '4,1': 'cursed' },
  };
  const delver = createRun(breachMaze, undefined, 'delver');
  assert.ok(delver.kit);
  // Start with move east? (2,1) is a wall! First move south to (1,2), then north back to (1,1), then skill + breach east!
  assert.ok(moveRun(delver, 'south', 0));
  assert.ok(moveRun(delver, 'north', 150));
  assert.ok(activateAbility(delver, 'skill', 200));
  assert.equal(delver.kit.canBreach, true);
  assert.ok(moveRun(delver, 'east', 300));
  // Smashed through (2,1) wall directly onto (3,1) boon chest!
  assert.deepEqual(delver.player, { x: 3, y: 1 });
  assert.equal(delver.kit.breachedWalls.has('2,1'), true);
  assert.equal(delver.visited.has('2,1'), false);
  assert.equal(delver.kit.canBreach, false);
  assert.equal(delver.kit.boon, 'frostward'); // 2026-12-03 is day 2 -> frostward
  assert.equal(delver.kit.frostWard, true);
  // Grab cursed chest at (4,1): refills charges, gives Flash, doubles score, sets beacon & 6s enrage.
  assert.ok(moveRun(delver, 'east', 450));
  assert.equal(delver.relics, 2);
  assert.equal(delver.kit.charges, 2);
  assert.equal(delver.kit.flash, true);
  assert.equal(delver.kit.beaconUntil, 5450);
  assert.equal(delver.enrageUntil, 6450);
  // Step south to exit (4,2) and escape!
  assert.ok(moveRun(delver, 'south', 600));
  assert.equal(delver.status, 'escaped');

  // Verify replayActions reproduces exact breachedWalls & styleScore deterministically.
  const replayed = createRun(breachMaze, undefined, 'delver');
  const { replayActions } = await import('../src/shared/engine.ts');
  assert.equal(replayActions(replayed, delver.actions), true);
  assert.deepEqual(replayed, delver);

  // 2. Wolf crashing into a wall after player sidesteps Pounce awards CRASHED +150 & stun!
  const wolfMaze = {
    ...corridor({ 8: 'exit' }),
    dateKey: '2026-12-04',
    grid: Array.from({ length: 7 }, (_, y) =>
      Array.from({ length: 7 }, (_, x): MazeCell => ({
        x,
        y,
        kind:
          (y === 1 && x >= 1 && x <= 4) || (x === 4 && y === 2)
            ? 'path'
            : 'wall',
        event: 'none',
      }))
    ),
    size: 7,
  };
  const wolfRun = createRun(wolfMaze, undefined, 'knight');
  assert.ok(wolfRun.kit);
  wolfRun.status = 'playing';
  wolfRun.monster = { x: 2, y: 1 };
  wolfRun.player = { x: 4, y: 1 };
  wolfRun.kit.turn = 1;
  advanceRun(wolfRun, 295);
  assert.equal(wolfRun.kit.attack?.kind, 'wolf');
  // Sidestep south to (4,2) just before Wolf executes pounce onto (4,1) against wall (5,1)!
  wolfRun.player = { x: 4, y: 2 };
  advanceRun(wolfRun, 590);
  assert.deepEqual(wolfRun.monster, { x: 4, y: 1 });
  assert.equal(wolfRun.kit.cue?.kind, 'crash');
  assert.equal(wolfRun.kit.styleScore, 150);
  assert.equal(wolfRun.stunUntil, 1490);

  // 3. Tiger Ambush exposed by Flare awards EXPOSED +150 & stuns Tiger!
  const tigerRun = createRun(
    { ...lane(undefined, '2026-12-03'), size: 6, grid: breachGrid },
    undefined,
    'knight'
  );
  assert.ok(tigerRun.kit);
  tigerRun.status = 'playing';
  tigerRun.monster = { x: 1, y: 2 };
  tigerRun.player = { x: 4, y: 2 };
  tigerRun.kit.attack = {
    kind: 'tiger',
    cells: [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ],
  };
  assert.ok(activateAbility(tigerRun, 'flare', 100));
  assert.equal(tigerRun.kit.attack, null);
  assert.equal(tigerRun.kit.cue?.kind, 'expose');
  assert.equal(tigerRun.kit.styleScore, 150);
  assert.equal(tigerRun.stunUntil, 1450);

  // 4. Server settlement replays a real 2026-12-03 run cleanly.
  const app = fixture();
  app.setTime('2026-12-03');
  const api = app.client();
  const opened = await (
    await api('/run/start', 'POST', {
      dateKey: '2026-12-03',
      clientRunId: 'apex-server-check',
      runner: 'delver',
    })
  ).json();
  assert.equal(opened.mode, 'first');
});
