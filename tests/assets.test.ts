import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  ACTOR_ROW,
  castName,
  chooseCast,
  restoreCast,
} from '../src/client/cast.ts';
import {
  AMBIENT_NOTES,
  LOOP_BEATS,
} from '../src/client/audio/ambient-score.ts';
import { FOLEY, FOLEY_RATE } from '../src/client/audio/foley.ts';

test('replay seeds produce all cast pairings and restore legacy cast snapshots', () => {
  const pairs = new Set();
  for (let seed = 0; seed < 256; seed++) {
    const id = 'run-' + seed;
    const cast = chooseCast(id);
    assert.deepEqual(chooseCast(id), cast);
    pairs.add(cast.runner + ':' + cast.hunter);
    assert.equal(ACTOR_ROW[cast.runner] < 4, true);
    assert.equal(ACTOR_ROW[cast.hunter] >= 4, true);
    assert.deepEqual(restoreCast(cast, id), cast);
  }
  assert.equal(pairs.size, 6);
  assert.equal(castName('delver'), 'Delver');
  assert.deepEqual(restoreCast({ runner: 'hamster', hunter: 'wolf' }, 'id'), {
    runner: 'delver',
    hunter: 'wolf',
  });
  assert.deepEqual(restoreCast({}, 'id'), chooseCast('id'));
});

test('the local actor atlas, sound samples and ambient loop cover all configured cues', () => {
  const atlas = readFileSync(
    new URL('../src/client/assets/actors.png', import.meta.url)
  );
  assert.equal(atlas.toString('ascii', 12, 16), 'IHDR');
  assert.equal(atlas.readUInt32BE(16), 8 * 16);
  assert.equal(atlas.readUInt32BE(20), (Math.max(...Object.values(ACTOR_ROW)) + 1) * 24);
  const wave = readFileSync(
    new URL('../src/client/assets/foley.wav', import.meta.url)
  );
  assert.equal(wave.toString('ascii', 36, 40), 'data');
  assert.equal(wave.readUInt32LE(24), FOLEY_RATE);
  const framesInWave = wave.readUInt32LE(40) / 2;
  let previousEnd = 0;
  for (const cue of Object.values(FOLEY)) {
    assert.ok(cue.offset >= previousEnd && cue.frames > 0);
    previousEnd = cue.offset + cue.frames;
    assert.ok(previousEnd <= framesInWave);
  }
  assert.ok(AMBIENT_NOTES.length > 30);
  assert.ok(
    AMBIENT_NOTES.every(
      ([start, duration]) => start >= 0 && start < LOOP_BEATS && duration > 0
    )
  );
});
