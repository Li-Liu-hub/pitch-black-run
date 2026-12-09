import type {
  Coord,
  DailyMaze,
  EventType,
  MazeCell,
} from '../../src/shared/types.ts';

export function corridor(
  events: Record<number, EventType> = { 12: 'exit' }
): DailyMaze {
  const grid = [
    [],
    Array.from({ length: 14 }, (_, x): MazeCell => ({
      x,
      y: 1,
      kind: x === 0 || x === 13 ? 'wall' : 'path',
      event: events[x] ?? 'none',
    })),
  ];
  return {
    dateKey: '2026-11-29',
    size: 14,
    grid,
    start: { x: 1, y: 1 },
    exit: { x: 12, y: 1 },
    optimalSteps: 11,
    totalRelics: 5,
  };
}

export const point = (x: number): Coord => ({ x, y: 1 });
