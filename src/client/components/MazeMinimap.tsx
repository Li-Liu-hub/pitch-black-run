import { DELTAS } from '../../shared/constants.ts';
import type { Run } from '../../shared/engine.ts';
import { coordKey, sameCoord } from '../../shared/maze.ts';
import { GAME_TEXT } from '../locale.ts';

type Props = {
  run: Run;
  revealAll: boolean;
  label?: string;
};

export function MazeMinimap({
  run,
  revealAll,
  label = GAME_TEXT.minimapDefault,
}: Props) {
  const { maze } = run;
  const size = maze.size;
  const breached = run.kit?.breachedWalls;

  // Reconstruct the player's actual step polyline (jumping 2 tiles on breached walls).
  const trailPoints: string[] = [];
  if (revealAll) {
    const seenBreach = new Set<string>();
    let cx = maze.start.x;
    let cy = maze.start.y;
    trailPoints.push(`${cx + 0.5},${cy + 0.5}`);
    for (const move of run.moves) {
      const d = DELTAS[move.direction];
      const nextX = cx + d.x;
      const nextY = cy + d.y;
      const key = `${nextX},${nextY}`;
      const cell = maze.grid[nextY]?.[nextX];
      if (cell?.kind === 'wall' && breached?.has(key) && !seenBreach.has(key)) {
        seenBreach.add(key);
        cx += d.x * 2;
        cy += d.y * 2;
      } else {
        cx = nextX;
        cy = nextY;
      }
      trailPoints.push(`${cx + 0.5},${cy + 0.5}`);
    }
  }

  return (
    <svg
      className="maze-minimap"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
    >
      <rect x={0} y={0} width={size} height={size} fill="#0b0912" />
      {maze.grid.flat().map((cell) => {
        const key = coordKey(cell);
        const isBreached = Boolean(breached?.has(key));
        const visited = run.visited.has(key);
        if (!revealAll && !visited && !isBreached) {
          return (
            <rect
              key={key}
              x={cell.x}
              y={cell.y}
              width={1}
              height={1}
              fill={cell.kind === 'wall' ? '#12101a' : '#181523'}
            />
          );
        }
        const isWall = cell.kind === 'wall' && !isBreached;
        const isExit = cell.event === 'exit';
        const isStart = sameCoord(cell, maze.start);
        const relicTier = maze.relicTiers?.[key] ?? 'gold';
        const relicColor =
          relicTier === 'cursed'
            ? '#fb7185'
            : relicTier === 'boon'
              ? '#38bdf8'
              : '#f59e0b';
        const fill = isWall
          ? '#161320'
          : isBreached
            ? '#7c6244'
            : visited
              ? '#3d4d63'
              : '#2a2538';
        return (
          <g key={key}>
            <rect
              x={cell.x + 0.04}
              y={cell.y + 0.04}
              width={0.92}
              height={0.92}
              fill={fill}
            />
            {isStart && (
              <circle
                cx={cell.x + 0.5}
                cy={cell.y + 0.5}
                r={0.22}
                fill="#93c5fd"
              />
            )}
            {isExit && (
              <rect
                x={cell.x + 0.16}
                y={cell.y + 0.16}
                width={0.68}
                height={0.68}
                fill="#10b981"
              />
            )}
            {revealAll && cell.event === 'relic' && (
              <polygon
                points={`${cell.x + 0.5},${cell.y + 0.16} ${cell.x + 0.84},${cell.y + 0.5} ${cell.x + 0.5},${cell.y + 0.84} ${cell.x + 0.16},${cell.y + 0.5}`}
                fill={run.consumed.has(key) ? '#fde68a' : relicColor}
                opacity={run.consumed.has(key) ? 0.55 : 1}
              />
            )}
            {revealAll && cell.event === 'mud' && (
              <circle
                cx={cell.x + 0.5}
                cy={cell.y + 0.5}
                r={0.2}
                fill="#a855f7"
                opacity={0.75}
              />
            )}
          </g>
        );
      })}
      {revealAll && trailPoints.length > 1 && (
        <polyline
          points={trailPoints.join(' ')}
          fill="none"
          stroke="#93c5fd"
          strokeWidth={0.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.85}
          pointerEvents="none"
        />
      )}
      {revealAll && run.monster && (
        <circle
          cx={run.monster.x + 0.5}
          cy={run.monster.y + 0.5}
          r={0.33}
          fill="#ff2a4b"
          stroke="#fff"
          strokeWidth={0.08}
          pointerEvents="none"
        />
      )}
      {run.status === 'caught' ? (
        <g pointerEvents="none" stroke="#ff92a0" strokeWidth={0.2}>
          <line
            x1={run.player.x + 0.2}
            y1={run.player.y + 0.2}
            x2={run.player.x + 0.8}
            y2={run.player.y + 0.8}
          />
          <line
            x1={run.player.x + 0.8}
            y1={run.player.y + 0.2}
            x2={run.player.x + 0.2}
            y2={run.player.y + 0.8}
          />
        </g>
      ) : (
        <circle
          cx={run.player.x + 0.5}
          cy={run.player.y + 0.5}
          r={0.28}
          fill="#ffffff"
          stroke="#10b981"
          strokeWidth={0.1}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}
