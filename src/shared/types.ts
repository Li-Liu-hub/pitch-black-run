export type Coord = Readonly<{ x: number; y: number }>;
export type CellKind = 'wall' | 'path';
export type EventType = 'none' | 'exit' | 'relic' | 'mud' | 'flare' | 'stun';
export type RelicTier = 'gold' | 'boon' | 'cursed';
export type DailyBoon = 'torch' | 'windstep' | 'frostward';
export type RoomTheme = 'vault' | 'mire' | 'hub';
export type SignKind = 'lantern' | 'mud';
export type MazeCell = Readonly<Coord & { kind: CellKind; event: EventType }>;
export type RunStatus = 'idle' | 'playing' | 'escaped' | 'caught';
export type RunMode = 'first' | 'replay' | 'practice';
export type Direction = 'north' | 'east' | 'south' | 'west';

export type DailyMaze = Readonly<{
  dateKey: string;
  size: number;
  grid: ReadonlyArray<ReadonlyArray<MazeCell>>;
  start: Coord;
  exit: Coord;
  optimalSteps: number;
  totalRelics: number;
  relicTiers?: Readonly<Record<string, RelicTier>>;
  roomThemes?: Readonly<Record<string, RoomTheme>>;
  signs?: Readonly<Record<string, SignKind>>;
  crackedWalls?: readonly string[];
}>;
