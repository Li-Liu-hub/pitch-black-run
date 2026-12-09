import { DELTAS, DIRECTIONS } from './constants.ts';
import type { Coord, DailyMaze, MazeCell } from './types.ts';

export const coordKey = ({ x, y }: Coord) => `${x},${y}`;
export const sameCoord = (a: Coord, b: Coord) => a.x === b.x && a.y === b.y;
export const manhattan = (a: Coord, b: Coord) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const adjacent = ({ x, y }: Coord) =>
  DIRECTIONS.map((direction) => ({
    x: x + DELTAS[direction].x,
    y: y + DELTAS[direction].y,
  }));
export const isPath = (maze: DailyMaze, { x, y }: Coord) =>
  maze.grid[y]?.[x]?.kind === 'path';

// Check every tile crossed by the ray, including both sides of a closed corner.
export function hasLineOfSight(
  maze: DailyMaze,
  from: Coord,
  to: Coord,
  range: number,
  revealWall = false,
  breached?: ReadonlySet<string>
) {
  const open = (coord: Coord) =>
    isPath(maze, coord) || Boolean(breached?.has(coordKey(coord)));
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  if (dx + dy > range) return false;
  const sx = Math.sign(to.x - from.x);
  const sy = Math.sign(to.y - from.y);
  let { x, y } = from;
  let columns = 0;
  let rows = 0;
  while (columns < dx || rows < dy) {
    const vertical = (2 * columns + 1) * dy;
    const horizontal = (2 * rows + 1) * dx;
    if (
      vertical === horizontal &&
      !(open({ x: x + sx, y }) && open({ x, y: y + sy }))
    )
      return false;
    if (vertical <= horizontal) {
      x += sx;
      columns++;
    }
    if (vertical >= horizontal) {
      y += sy;
      rows++;
    }
    const tile = maze.grid[y]?.[x];
    if (!tile) return false;
    if (!open(tile)) return revealWall && columns === dx && rows === dy;
  }
  return true;
}

const OCTANTS: readonly (readonly [number, number, number, number])[] = [
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [0, -1, 1, 0],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [0, -1, -1, 0],
  [0, 1, -1, 0],
  [1, 0, 0, -1],
];

// Recursive circular shadowcasting inspired by rot.js.
export function computeShadowcast(
  maze: DailyMaze,
  origin: Coord,
  radius: number,
  breached?: ReadonlySet<string>
): Set<MazeCell> {
  const visible = new Set<MazeCell>();
  const center = maze.grid[origin.y]?.[origin.x];
  if (center) visible.add(center);
  for (const neighbor of adjacent(origin)) {
    const cell = maze.grid[neighbor.y]?.[neighbor.x];
    if (cell) visible.add(cell);
  }
  const radiusSq = (radius + 0.35) ** 2;
  const isBlocked = (x: number, y: number) => {
    const tile = maze.grid[y]?.[x];
    if (!tile) return true;
    return tile.kind === 'wall' && !breached?.has(coordKey(tile));
  };

  function castLight(
    row: number,
    startSlope: number,
    endSlope: number,
    xx: number,
    xy: number,
    yx: number,
    yy: number
  ) {
    if (startSlope < endSlope) return;
    let nextStart = startSlope;
    for (let distance = row; distance <= radius; distance++) {
      let blocked = false;
      for (let dx = -distance; dx <= 0; dx++) {
        const dy = -distance;
        const leftSlope = (dx - 0.5) / (dy + 0.5);
        const rightSlope = (dx + 0.5) / (dy - 0.5);
        if (startSlope < rightSlope) continue;
        if (endSlope > leftSlope) break;
        const mx = origin.x + dx * xx + dy * xy;
        const my = origin.y + dx * yx + dy * yy;
        const cell = maze.grid[my]?.[mx];
        if (cell && dx * dx + dy * dy <= radiusSq) visible.add(cell);
        const opaque = isBlocked(mx, my);
        if (blocked) {
          if (opaque) {
            nextStart = rightSlope;
          } else {
            blocked = false;
            startSlope = nextStart;
          }
        } else if (opaque && distance < radius) {
          blocked = true;
          castLight(distance + 1, startSlope, leftSlope, xx, xy, yx, yy);
          nextStart = rightSlope;
        }
      }
      if (blocked) break;
    }
  }

  for (const [xx, xy, yx, yy] of OCTANTS) {
    castLight(1, 1, 0, xx, xy, yx, yy);
  }
  return visible;
}

export function searchPaths(
  start: Coord,
  passable: (coord: Coord) => boolean,
  target?: Coord
) {
  const order = [start];
  const distances = new Map([[coordKey(start), 0]]);
  const previous = new Map<string, Coord>();
  for (const cell of order) {
    if (target && sameCoord(cell, target)) break;
    const distance = distances.get(coordKey(cell))!;
    for (const next of adjacent(cell)) {
      const key = coordKey(next);
      if (distances.has(key) || !passable(next)) continue;
      distances.set(key, distance + 1);
      previous.set(key, cell);
      order.push(next);
    }
  }
  return { order, distances, previous };
}

export function routeTo(end: Coord, previous: ReadonlyMap<string, Coord>) {
  const route = [end];
  for (
    let cell = previous.get(coordKey(end));
    cell;
    cell = previous.get(coordKey(cell))
  )
    route.push(cell);
  return route.reverse();
}
