import { DELTAS } from '../shared/constants.ts';
import { isPath } from '../shared/maze.ts';
import type { Coord, DailyMaze, Direction } from '../shared/types.ts';

const keys = new Map<string, Direction>([
  ['w', 'north'],
  ['arrowup', 'north'],
  ['d', 'east'],
  ['arrowright', 'east'],
  ['s', 'south'],
  ['arrowdown', 'south'],
  ['a', 'west'],
  ['arrowleft', 'west'],
]);
export const keyboardDirection = (key: string) => keys.get(key.toLowerCase());

type Point = { x: number; y: number };
type Bounds = { left: number; top: number; width: number; height: number };

function byAxis(x: number, y: number): Direction {
  if (Math.abs(x) >= Math.abs(y)) return x > 0 ? 'east' : 'west';
  return y > 0 ? 'south' : 'north';
}

export function pointerDirection(
  start: Point,
  end: Point,
  bounds: Bounds,
  maze: DailyMaze,
  player: Coord,
  tiles: number,
  swipeMin: number,
  origin?: Coord
): Direction | undefined {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) >= swipeMin) return byAxis(dx, dy);
  const x = (end.x - bounds.left) / bounds.width;
  const y = (end.y - bounds.top) / bounds.height;
  if (!(x >= 0 && y >= 0 && x < 1 && y < 1)) return;
  const center = Math.floor(tiles / 2);
  const tx =
    Math.floor(x * tiles + (origin?.x ?? player.x - center)) - player.x;
  const ty =
    Math.floor(y * tiles + (origin?.y ?? player.y - center)) - player.y;
  const distance = Math.max(Math.abs(tx), Math.abs(ty));
  if (distance < 1 || distance > 2) return;
  const direction = byAxis(tx, ty);
  const delta = DELTAS[direction];
  return origin ||
    isPath(maze, { x: player.x + delta.x, y: player.y + delta.y })
    ? direction
    : undefined;
}

export function isEditing(node: EventTarget | null) {
  return (
    node instanceof HTMLElement &&
    (node.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName))
  );
}
