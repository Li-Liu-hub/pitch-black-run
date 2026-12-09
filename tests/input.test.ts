import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyboardDirection, pointerDirection } from '../src/client/input.ts';
import { generateMaze } from '../src/shared/maze.ts';

const maze = generateMaze('2026-01-01');
const viewport = { left: 20, top: 30, width: 270, height: 270 };
const center = { x: 155, y: 165 };
const input = (end, start = end) =>
  pointerDirection(start, end, viewport, maze, maze.start, 9, 24);

test('WASD and arrow keys select the same directions', () => {
  for (const [a, b, direction] of [
    ['W', 'ArrowUp', 'north'],
    ['s', 'ArrowDown', 'south'],
    ['A', 'ArrowLeft', 'west'],
    ['d', 'ArrowRight', 'east'],
  ]) {
    assert.equal(keyboardDirection(a), direction);
    assert.equal(keyboardDirection(b), direction);
  }
  assert.equal(keyboardDirection('Space'), undefined);
});

test('taps resolve CSS pixels to one valid step and respect the canvas bounds', () => {
  assert.equal(input({ x: 155, y: 195 }), 'south');
  assert.equal(input({ x: 186, y: 222 }), 'south');
  assert.equal(input({ x: 185, y: 165 }), undefined);
  assert.equal(input({ x: 155, y: 258 }), undefined);
  assert.equal(input({ x: 155, y: 301 }), undefined);
  assert.equal(input(center), undefined);
});

test('swipes cross the CSS threshold once and prefer the predominant axis', () => {
  assert.equal(input({ x: 155, y: 189 }, center), 'south');
  assert.equal(input({ x: 184, y: 183 }, center), 'east');
  assert.equal(input({ x: 155, y: 142 }, center), undefined);
});
