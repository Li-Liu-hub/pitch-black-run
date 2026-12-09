import { COLORS, DELTAS, DIRECTIONS } from '../../shared/constants.ts';
import type { Run } from '../../shared/engine.ts';
import {
  abilityReady,
  activeCombo,
  adjacentCrackedWall,
  breachLanding,
  COMBO_WINDOW_MS,
  drillTarget,
  flareRadius,
  frontVisibleMud,
  moveDelay,
  torchRadius,
} from '../../shared/arsenal.ts';
import { coordKey, manhattan, sameCoord } from '../../shared/maze.ts';
import type { Coord, Direction } from '../../shared/types.ts';
import type { Cast } from '../cast.ts';
import { CANVAS_TEXT, canvasFont } from '../locale.ts';
import { drawActor, type DungeonArt } from './art.ts';
import { VisualEffects } from './effects.ts';
import {
  darkRelicGlints,
  eventVisibility,
  exploredTiles,
  hunterDarkSense,
  litTiles,
} from './model.ts';
import {
  buildGround,
  drawCrackedWall,
  drawExitGate,
  drawSign,
  eventMark,
  glow,
} from './sprites.ts';

type Motion = { from: Coord; to: Coord; at: number; duration: number };

function displayed(motion: Motion, time: number): Coord {
  const progress = motion.duration
    ? Math.min(1, (time - motion.at) / motion.duration)
    : 1;
  const eased = 1 - (1 - progress) ** 3;
  return {
    x: motion.from.x + (motion.to.x - motion.from.x) * eased,
    y: motion.from.y + (motion.to.y - motion.from.y) * eased,
  };
}

function transition(
  motion: Motion | null,
  next: Coord,
  at: number,
  duration: number
): Motion {
  if (motion && sameCoord(motion.to, next)) return motion;
  return {
    from: motion ? displayed(motion, at) : next,
    to: next,
    at,
    duration,
  };
}

export type WallHit = { direction: Direction; at: number; run: Run };

export class MazePainter {
  origin: Coord = { x: 0, y: 0 };
  private run: Run | null = null;
  private player: Motion | null = null;
  private monster: Motion | null = null;
  private playerLeft = false;
  private monsterLeft = true;
  private vfx = new VisualEffects();
  private look: Coord = { x: 0, y: 0 };
  private lastLookAt = 0;
  private ground: {
    maze: Run['maze'];
    art: DungeonArt | null;
    canvas: HTMLCanvasElement | null;
  } | null = null;

  draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    run: Run,
    warning: number | null,
    warningAngle: number | null,
    reduced: boolean,
    cast: Cast,
    art: DungeonArt | null,
    wallHit: WallHit | null,
    paused: boolean
  ) {
    const visualNow = performance.now();
    if (run !== this.run) {
      this.run = run;
      this.player = this.monster = null;
      this.playerLeft = false;
      this.monsterLeft = true;
      this.look = { x: 0, y: 0 };
      this.lastLookAt = 0;
      this.vfx.reset(run);
    }
    this.vfx.sync(run, visualNow, reduced, this.playerLeft);

    const shake = this.vfx.shakeOffset(visualNow, reduced);
    const zoom = this.vfx.zoomScale(visualNow, reduced);
    const center = width / 2;
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, width, width);
    ctx.save();
    if (shake.x || shake.y) ctx.translate(shake.x, shake.y);
    if (zoom !== 1) {
      ctx.translate(center, center);
      ctx.scale(zoom, zoom);
      ctx.translate(-center, -center);
    }

    const { rules } = run;
    const time = this.vfx.effectiveTime(visualNow, run.timeMs);
    const finished = run.status === 'caught' || run.status === 'escaped';
    const enraged = time < run.enrageUntil;
    const frozen = time < run.stunUntil;
    const exitUnlocked = run.relics >= rules.EXIT_RELIC_GOAL;
    const duration = reduced || finished ? 0 : rules.MOVE_ANIMATION_MS;
    const last = run.moves.at(-1)?.direction;
    if (last === 'east' || last === 'west') this.playerLeft = last === 'west';
    this.player = transition(
      this.player,
      run.player,
      time,
      Math.min(duration, moveDelay(run))
    );
    if (run.monster) {
      if (this.monster && this.monster.to.x !== run.monster.x) {
        this.monsterLeft = this.monster.to.x > run.monster.x;
      }
      this.monster = transition(
        this.monster,
        run.monster,
        time,
        Math.min(
          duration,
          enraged ? rules.MONSTER_ENRAGE_TICK_MS : rules.MONSTER_BASE_TICK_MS
        )
      );
    }
    const player = displayed(this.player, time);
    const dt = this.lastLookAt
      ? Math.min(0.1, Math.max(0, (visualNow - this.lastLookAt) / 1000))
      : 0;
    this.lastLookAt = visualNow;
    const targetLook =
      !reduced && !finished && last && run.status === 'playing'
        ? { x: DELTAS[last].x * 0.26, y: DELTAS[last].y * 0.26 }
        : { x: 0, y: 0 };
    if (reduced) {
      this.look = { x: 0, y: 0 };
    } else {
      const blend = dt ? 1 - Math.exp(-dt * 12) : 1;
      this.look = {
        x: this.look.x + (targetLook.x - this.look.x) * blend,
        y: this.look.y + (targetLook.y - this.look.y) * blend,
      };
    }
    const tiles = rules.VIEWPORT_TILES;
    const tile = width / tiles;
    const camera = (value: number) =>
      Math.max(
        0,
        Math.min(run.maze.size - tiles, value - Math.floor(tiles / 2))
      );
    const ox = camera(player.x + this.look.x);
    const oy = camera(player.y + this.look.y);
    this.origin = { x: ox, y: oy };
    const xFor = (x: number) => (x - ox + 0.5) * tile;
    const yFor = (y: number) => (y - oy + 0.5) * tile;
    const px = xFor(player.x);
    const py = yFor(player.y);
    const lit = litTiles(run);
    const explored = exploredTiles(run);
    const hasFogMemory = rules.TORCH_RADIUS_TILES > 1;
    const isLit = ({ x, y }: Coord) => {
      const cell = run.maze.grid[y]?.[x];
      return Boolean(cell && lit.has(cell));
    };
    const isExplored = ({ x, y }: Coord) => {
      const cell = run.maze.grid[y]?.[x];
      return Boolean(cell && explored.has(cell));
    };
    const flare = time < run.flareUntil;

    ctx.imageSmoothingEnabled = false;
    if (this.ground?.maze !== run.maze || this.ground.art !== art) {
      this.ground = { maze: run.maze, art, canvas: buildGround(run.maze, art) };
    }

    // Layer 1: Explored Fog-of-War memory (static dungeon terrain and trails).
    if (hasFogMemory && explored.size > 0) {
      ctx.save();
      ctx.beginPath();
      for (const cell of explored) {
        if (!lit.has(cell))
          ctx.rect(
            xFor(cell.x) - tile / 2,
            yFor(cell.y) - tile / 2,
            tile + 0.5,
            tile + 0.5
          );
      }
      ctx.clip();
      if (this.ground.canvas) {
        ctx.drawImage(
          this.ground.canvas,
          -ox * tile,
          -oy * tile,
          run.maze.size * tile,
          run.maze.size * tile
        );
      }
      ctx.fillStyle = '#070913be';
      ctx.fillRect(0, 0, width, width);
      for (const cell of explored) {
        if (lit.has(cell)) continue;
        const key = coordKey(cell);
        const breached = Boolean(run.kit?.breachedWalls.has(key));
        const isCracked = Boolean(
          !breached && run.maze.crackedWalls?.includes(key)
        );
        const x = xFor(cell.x);
        const y = yFor(cell.y);
        if (isCracked) {
          ctx.save();
          ctx.globalAlpha = 0.55;
          drawCrackedWall(ctx, x, y, tile, false, reduced, time);
          ctx.restore();
          continue;
        }
        if (cell.kind !== 'path' && !breached) continue;
        if (breached) {
          ctx.fillStyle = '#5c4d3e99';
          ctx.fillRect(
            x - tile * 0.42,
            y - tile * 0.42,
            tile * 0.84,
            tile * 0.84
          );
        }
        if (run.visited.has(key)) {
          ctx.fillStyle = '#8fa49a24';
          ctx.fillRect(
            x - tile * 0.06,
            y + tile * 0.16,
            tile * 0.12,
            tile * 0.06
          );
        }
        const exploredSign = run.maze.signs?.[key];
        if (exploredSign) {
          ctx.save();
          ctx.globalAlpha = 0.45;
          drawSign(ctx, exploredSign, x, y, tile);
          ctx.restore();
        }
        if (cell.event === 'exit') {
          ctx.save();
          ctx.globalAlpha = 0.45;
          drawExitGate(
            ctx,
            art,
            x,
            y,
            tile,
            exitUnlocked,
            reduced ? 0 : time,
            run.relics,
            rules.EXIT_RELIC_GOAL
          );
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // Layer 2: Live flickering torchlight (or wide tactical flare).
    ctx.save();
    ctx.beginPath();
    for (const cell of lit)
      ctx.rect(
        xFor(cell.x) - tile / 2,
        yFor(cell.y) - tile / 2,
        tile + 0.5,
        tile + 0.5
      );
    ctx.clip();
    if (this.ground.canvas)
      ctx.drawImage(
        this.ground.canvas,
        -ox * tile,
        -oy * tile,
        run.maze.size * tile,
        run.maze.size * tile
      );
    ctx.fillStyle = '#aeb8a630';
    for (const cell of lit) {
      if (cell.kind === 'path' && run.visited.has(coordKey(cell)))
        ctx.fillRect(
          xFor(cell.x) - tile * 0.06,
          yFor(cell.y) + tile * 0.16,
          tile * 0.12,
          tile * 0.065
        );
    }

    const flicker = reduced || paused ? 0 : Math.sin(visualNow / 135) * 0.09;
    const baseRadius = torchRadius(run);
    const light = flare
      ? flareRadius(run) + 0.85
      : baseRadius > 1
        ? baseRadius + 0.55 + flicker
        : 1.65;
    glow(
      ctx,
      px,
      py,
      tile * light,
      flare ? '#9be4ff56' : '#f7b66c44'
    );
    const shade = ctx.createRadialGradient(
      px,
      py,
      tile * (baseRadius > 1 ? 0.8 : 0.45),
      px,
      py,
      tile * light
    );
    shade.addColorStop(0, '#07081100');
    shade.addColorStop(0.68, flare ? '#080a1622' : '#08081448');
    shade.addColorStop(1, flare ? '#0808126c' : '#080812ba');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, width);

    const activeCracked =
      !finished &&
      run.rules.TACTICAL_REDESIGN > 0 &&
      run.kit?.cast.runner === 'delver' &&
      abilityReady(run, 'skill')
        ? adjacentCrackedWall(run)
        : null;
    for (const cell of lit) {
      const key = coordKey(cell);
      const breached = Boolean(run.kit?.breachedWalls.has(key));
      const isCracked = Boolean(
        !breached && run.maze.crackedWalls?.includes(key)
      );
      const x = xFor(cell.x);
      const y = yFor(cell.y);
      if (isCracked) {
        const wallReady = Boolean(
          activeCracked && sameCoord(activeCracked.wall, cell)
        );
        drawCrackedWall(ctx, x, y, tile, wallReady, reduced, visualNow);
        continue;
      }
      if (cell.kind !== 'path' && !breached) continue;
      if (breached) {
        ctx.fillStyle = '#3b3341';
        ctx.fillRect(
          x - tile * 0.48,
          y - tile * 0.48,
          tile * 0.96,
          tile * 0.96
        );
        ctx.fillStyle = '#8b7355';
        ctx.fillRect(
          x - tile * 0.38,
          y - tile * 0.34,
          tile * 0.22,
          tile * 0.14
        );
        ctx.fillRect(
          x + tile * 0.14,
          y + tile * 0.18,
          tile * 0.24,
          tile * 0.14
        );
        ctx.fillStyle = '#d6c19e44';
        ctx.fillRect(
          x - tile * 0.18,
          y - tile * 0.08,
          tile * 0.36,
          tile * 0.16
        );
      }
      if (manhattan(run.player, cell) === 1) {
        const offset = tile * 0.43;
        const side = tile * 0.16;
        const weight = Math.max(1, tile * 0.033);
        ctx.fillStyle = '#ebb87914';
        ctx.fillRect(x - offset, y - offset, offset * 2, offset * 2);
        ctx.fillStyle = '#e1bc84ba';
        for (const sign of [-1, 1]) {
          const bx = x + sign * offset - (sign === 1 ? side : 0);
          const by = y + sign * offset - (sign === 1 ? side : 0);
          ctx.fillRect(
            bx,
            y + sign * (offset - weight / 2) - weight / 2,
            side,
            weight
          );
          ctx.fillRect(
            x + sign * (offset - weight / 2) - weight / 2,
            by,
            weight,
            side
          );
        }
      }
      if (cell.event === 'exit') {
        drawExitGate(
          ctx,
          art,
          x,
          y,
          tile,
          exitUnlocked,
          reduced ? 0 : time,
          run.relics,
          rules.EXIT_RELIC_GOAL
        );
      }
      const litSign = run.maze.signs?.[key];
      if (litSign) drawSign(ctx, litSign, x, y, tile);
      const visible = eventVisibility(run, cell);
      if (visible !== 'none')
        eventMark(
          ctx,
          cell.event,
          x,
          y,
          tile,
          visible === 'full',
          reduced ? 0 : visualNow,
          run.maze.relicTiers?.[key] ?? 'gold'
        );
    }

    if (!reduced && !paused && !finished) {
      const moteColor = flare ? '#bae6fd' : '#fde68a';
      const maxSpan = tile * Math.max(1.4, baseRadius + 0.35);
      for (let i = 0; i < 12; i++) {
        const seedAngle = i * 2.39996 + visualNow * 0.00035 * (i % 2 ? 1 : -1);
        const orbit = ((i * 37) % 100) / 100;
        const r = maxSpan * (0.28 + 0.68 * orbit);
        const drift = Math.sin(visualNow * 0.0021 + i * 1.7) * tile * 0.14;
        const mx = px + Math.cos(seedAngle) * r;
        const my = py + Math.sin(seedAngle) * r + drift;
        const moteAlpha =
          0.16 + 0.24 * (0.5 + 0.5 * Math.sin(visualNow * 0.0032 + i * 2.1));
        ctx.save();
        ctx.globalAlpha = moteAlpha;
        ctx.fillStyle = moteColor;
        const size = i % 3 === 0 ? 2 : 1.5;
        ctx.fillRect(Math.round(mx), Math.round(my), size, size);
        ctx.restore();
      }
    }

    if (
      this.monster &&
      run.monster &&
      (isLit(run.monster) || run.status === 'caught')
    ) {
      const point = displayed(this.monster, time);
      const x = xFor(point.x);
      const y = yFor(point.y);
      const color = frozen ? '#70d2f8' : '#ee4d63';
      glow(ctx, x, y, tile * (enraged ? 1.55 : 1.17), color + '99');
      const monsterFlash = this.vfx.actorFlash(visualNow, 'monster');
      if (monsterFlash) glow(ctx, x, y, tile * 0.72, monsterFlash + 'dd');
      ctx.fillStyle = color + '80';
      ctx.fillRect(x - tile * 0.29, y + tile * 0.25, tile * 0.58, tile * 0.07);
      const frame =
        frozen || reduced || finished ? 0 : Math.floor(time / 130) % 2;
      const wind =
        !reduced && !frozen && !finished && run.kit?.attack
          ? 0.5 + 0.5 * Math.sin(visualNow / 70)
          : 0;
      const mxScale = 1 + 0.1 * wind;
      const myScale = 1 - 0.06 * wind;
      ctx.save();
      ctx.translate(x, y + tile * 0.3);
      ctx.scale(mxScale, myScale);
      if (art)
        drawActor(
          ctx,
          art,
          cast.hunter,
          frame,
          0,
          0,
          Math.max(1.15, Math.round(tile / 16)),
          this.monsterLeft
        );
      else
        ctx.fillRect(
          -tile * 0.17,
          -tile * 0.4,
          tile * 0.34,
          tile * 0.3
        );
      ctx.restore();
    }
    ctx.restore();

    // Layer 3: Darkness clues (telegraphs, breach walls, relic glints, predator eyes, VFX).
    const trap = run.hunt?.mode === 'cutoff' ? run.hunt.target : null;
    if (
      trap &&
      !finished &&
      !frozen &&
      (isLit(trap) ||
        (hasFogMemory &&
          (isExplored(trap) || manhattan(run.player, trap) <= 4)))
    ) {
      const x = xFor(trap.x);
      const y = yFor(trap.y);
      const side = tile * 0.68;
      const edge = Math.max(1, tile * 0.065);
      ctx.save();
      ctx.globalAlpha = isLit(trap) ? 1 : 0.72;
      ctx.fillStyle = '#ff9d68';
      ctx.fillRect(x - side / 2, y - side / 2, side, edge);
      ctx.fillRect(x - side / 2, y + side / 2 - edge, side, edge);
      ctx.fillStyle = '#ff9d6833';
      ctx.fillRect(x - side / 2, y - side / 2 + edge, side, side - 2 * edge);
      ctx.restore();
    }

    const warned = run.kit?.attack;
    if (warned && !finished && !frozen) {
      const side = tile * 0.84;
      const weight = Math.max(2, tile * 0.065);
      const blink =
        run.rules.TACTICAL_REDESIGN > 0 || reduced
          ? 0.92
          : 0.62 + 0.38 * Math.sin(visualNow / 75);
      const fill = warned.kind === 'lion' ? '#eb804648' : '#ff465e54';
      const stroke = warned.kind === 'lion' ? '#ffc875' : '#ff8588';
      const shownCells: Coord[] = [];
      for (const cell of warned.cells) {
        const show =
          isLit(cell) ||
          (hasFogMemory &&
            (isExplored(cell) || manhattan(run.player, cell) <= 4));
        if (!show) continue;
        shownCells.push(cell);
        const x = xFor(cell.x) - side / 2;
        const y = yFor(cell.y) - side / 2;
        ctx.save();
        ctx.globalAlpha = isLit(cell) ? blink : blink * 0.82;
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, side, side);
        ctx.beginPath();
        ctx.rect(x, y, side, side);
        ctx.clip();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1.4, tile * 0.045);
        const step = Math.max(5, tile * 0.2);
        ctx.beginPath();
        for (let offset = -side; offset < side * 2; offset += step) {
          ctx.moveTo(x + offset, y + side);
          ctx.lineTo(x + offset + side, y);
        }
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = isLit(cell) ? blink : blink * 0.86;
        ctx.fillStyle = stroke;
        ctx.fillRect(x, y, side, weight);
        ctx.fillRect(x, y + side - weight, side, weight);
        ctx.fillRect(x, y, weight, side);
        ctx.fillRect(x + side - weight, y, weight, side);
        ctx.restore();
      }
      if (shownCells.length > 0 && run.rules.TACTICAL_REDESIGN > 0) {
        const anchor =
          shownCells.find((c) => sameCoord(c, run.player)) ?? shownCells[0]!;
        const label =
          warned.kind === 'lion'
            ? CANVAS_TEXT.zoneLion
            : warned.kind === 'wolf'
              ? CANVAS_TEXT.zoneWolf
              : CANVAS_TEXT.zoneTiger;
        const tx = xFor(anchor.x);
        const ty = yFor(anchor.y) - side * 0.62;
        ctx.save();
        const fontSize = Math.max(9, Math.round(tile * 0.24));
        ctx.font = canvasFont(fontSize);
        const padW = Math.max(26, ctx.measureText(label).width + 8);
        const padH = fontSize + 6;
        ctx.fillStyle = '#1d0d16ee';
        ctx.fillRect(tx - padW / 2, ty - padH / 2, padW, padH);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(tx - padW / 2, ty - padH / 2, padW, padH);
        ctx.fillStyle = stroke;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, tx, ty + 0.5);
        ctx.restore();
      }
    }

    if (
      !finished &&
      run.rules.TACTICAL_REDESIGN > 0 &&
      run.kit
    ) {
      const pulse = reduced ? 0.85 : 0.6 + 0.35 * Math.sin(visualNow / 110);
      const mudTarget = run.kit.flare ? frontVisibleMud(run) : null;
      if (mudTarget) {
        const mx = xFor(mudTarget.x);
        const my = yFor(mudTarget.y);
        const s = tile * 0.72;
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(1.5, tile * 0.05);
        ctx.strokeRect(mx - s / 2, my - s / 2, s, s);
        ctx.restore();
      }
      if (
        run.kit.cast.runner === 'knight' &&
        abilityReady(run, 'skill')
      ) {
        ctx.save();
        ctx.globalAlpha = pulse * 0.82;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = Math.max(2, tile * 0.055);
        ctx.beginPath();
        ctx.arc(px, py, tile * 0.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    } else if (
      !finished &&
      run.rules.ACTION_OVERHAUL > 0 &&
      run.kit &&
      abilityReady(run, 'skill')
    ) {
      const pulse = reduced ? 0.8 : 0.55 + 0.4 * Math.sin(visualNow / 110);
      if (run.kit.cast.runner === 'delver') {
        const hit = drillTarget(run, run.player, run.kit.lastDir);
        if (hit) {
          const wx = xFor(hit.wall.x);
          const wy = yFor(hit.wall.y);
          const side = tile * 0.78;
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = Math.max(2, tile * 0.065);
          ctx.strokeRect(wx - side / 2, wy - side / 2, side, side);
          ctx.fillStyle = '#fbbf2433';
          ctx.fillRect(wx - side / 2, wy - side / 2, side, side);
          ctx.beginPath();
          ctx.moveTo(wx - side * 0.25, wy - side * 0.25);
          ctx.lineTo(wx + side * 0.25, wy + side * 0.25);
          ctx.moveTo(wx + side * 0.25, wy - side * 0.25);
          ctx.lineTo(wx - side * 0.25, wy + side * 0.25);
          ctx.stroke();
          ctx.restore();
        }
      } else if (run.kit.cast.runner === 'knight') {
        const inBash = Boolean(
          (run.monster && manhattan(run.player, run.monster) <= 3) ||
            DIRECTIONS.some((dir) => {
              const d = DELTAS[dir];
              const cx = run.player.x + d.x;
              const cy = run.player.y + d.y;
              const cell = run.maze.grid[cy]?.[cx];
              return (
                cell?.event === 'mud' && !run.consumed.has(coordKey(cell))
              );
            })
        );
        if (inBash) {
          ctx.save();
          ctx.globalAlpha = pulse * 0.75;
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = Math.max(2, tile * 0.055);
          ctx.beginPath();
          ctx.arc(px, py, tile * 0.62, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    } else if (
      !finished &&
      run.rules.APEX_EDITION &&
      run.kit?.cast.runner === 'delver' &&
      run.kit.canBreach &&
      run.kit.sureFootUntil > time
    ) {
      const pulse = reduced ? 0.8 : 0.55 + 0.4 * Math.sin(visualNow / 110);
      for (const dir of DIRECTIONS) {
        const hit = breachLanding(run, run.player, dir);
        if (!hit) continue;
        const wx = xFor(hit.wall.x);
        const wy = yFor(hit.wall.y);
        const side = tile * 0.78;
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = Math.max(2, tile * 0.06);
        ctx.strokeRect(wx - side / 2, wy - side / 2, side, side);
        ctx.fillStyle = '#fbbf2433';
        ctx.fillRect(wx - side / 2, wy - side / 2, side, side);
        ctx.restore();
      }
    }

    if (!finished && hasFogMemory && !run.rules.TACTICAL_REDESIGN) {
      for (const { cell: relic, tier } of darkRelicGlints(run)) {
        const rx = xFor(relic.x);
        const ry = yFor(relic.y);
        if (rx < -tile || ry < -tile || rx > width + tile || ry > width + tile)
          continue;
        const phase =
          ((visualNow + (relic.x * 197 + relic.y * 313)) % 1400) / 1400;
        const strength = reduced
          ? 0.55
          : Math.max(0, Math.sin(phase * Math.PI)) ** 2;
        if (strength < 0.08) continue;
        const auraColor =
          tier === 'boon'
            ? '#38bdf899'
            : tier === 'cursed'
              ? '#ff2a4b99'
              : '#f59e0b88';
        const glintColor =
          tier === 'boon'
            ? '#bae6fd'
            : tier === 'cursed'
              ? '#fda4af'
              : '#fef08a';
        ctx.save();
        ctx.globalAlpha = strength * (flare ? 0.92 : 0.78);
        glow(ctx, rx, ry, tile * 0.45, auraColor);
        ctx.fillStyle = glintColor;
        const arm = tile * (0.12 + 0.08 * strength);
        const thick = Math.max(1.5, tile * 0.032);
        ctx.fillRect(rx - arm, ry - thick / 2, arm * 2, thick);
        ctx.fillRect(rx - thick / 2, ry - arm, thick, arm * 2);
        ctx.restore();
      }
    }

    const darkHunter = hunterDarkSense(run);
    if (darkHunter && !finished) {
      const point = this.monster
        ? displayed(this.monster, time)
        : darkHunter.cell;
      const hx = xFor(point.x);
      const hy = yFor(point.y);
      if (hx > -tile && hy > -tile && hx < width + tile && hy < width + tile) {
        const closeness = Math.max(0.25, 1 - (darkHunter.steps - 1) / 7);
        const pulse = reduced
          ? 0.75
          : 0.45 +
            0.55 *
              (0.5 +
                0.5 *
                  Math.sin(visualNow / (darkHunter.enraged ? 110 : 210)));
        ctx.save();
        ctx.globalAlpha = closeness * pulse;
        const eyeColor = frozen
          ? '#7dd3fc'
          : darkHunter.enraged
            ? '#ff2a4b'
            : '#ff6b7f';
        glow(
          ctx,
          hx,
          hy,
          tile * (darkHunter.enraged ? 0.72 : 0.52),
          eyeColor + '66'
        );
        const eyeW = Math.max(2, tile * 0.085);
        const eyeH = Math.max(2, tile * 0.055);
        const gap = tile * 0.095;
        ctx.fillStyle = eyeColor;
        ctx.fillRect(hx - gap - eyeW / 2, hy - tile * 0.06, eyeW, eyeH);
        ctx.fillRect(hx + gap - eyeW / 2, hy - tile * 0.06, eyeW, eyeH);
        ctx.restore();
      }
    }

    this.vfx.drawRings(ctx, xFor, yFor, tile, visualNow);
    this.vfx.drawParticles(ctx, xFor, yFor, tile, visualNow);

    const spawnAge = run.spawnedAt === null ? Infinity : time - run.spawnedAt;
    const newThreat = spawnAge < 460;
    if (warning !== null || newThreat || run.status === 'caught') {
      const beat = warning ? (time % warning) / warning : 1;
      const pulse = reduced ? 0.31 : 0.16 + 0.26 * (1 - beat) ** 3;
      const edge = ctx.createRadialGradient(
        center,
        center,
        width * 0.28,
        center,
        center,
        width * 0.68
      );
      edge.addColorStop(0, 'transparent');
      edge.addColorStop(
        1,
        `rgba(232,34,61,${run.status === 'caught' ? 0.62 : newThreat && !reduced ? 0.62 - spawnAge / 1250 : pulse * 0.85})`
      );
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, width, width);

      if (
        warningAngle !== null &&
        warning !== null &&
        run.status === 'playing' &&
        hasFogMemory
      ) {
        const dx = Math.cos(warningAngle) * width * 0.48;
        const dy = Math.sin(warningAngle) * width * 0.48;
        const dirGlow = ctx.createRadialGradient(
          center + dx,
          center + dy,
          width * 0.02,
          center + dx,
          center + dy,
          width * 0.42
        );
        dirGlow.addColorStop(
          0,
          `rgba(255, 42, 75, ${Math.min(0.68, pulse * 1.45)})`
        );
        dirGlow.addColorStop(1, 'transparent');
        ctx.fillStyle = dirGlow;
        ctx.fillRect(0, 0, width, width);
      }
    }

    const impact =
      wallHit?.run === run && !paused && !finished ? wallHit : null;
    const impactAge = impact ? visualNow - impact.at : Infinity;
    const delta = impact ? DELTAS[impact.direction] : { x: 0, y: 0 };
    const shove =
      !reduced && impactAge < 120
        ? tile * 0.12 * Math.sin((Math.PI * impactAge) / 120)
        : 0;
    if (impactAge < 175) {
      ctx.fillStyle = '#ed997084';
      const x = xFor(run.player.x) + delta.x * tile * 0.47;
      const y = yFor(run.player.y) + delta.y * tile * 0.47;
      const h = delta.x ? tile * 0.36 : tile * 0.07;
      const w = delta.x ? tile * 0.07 : tile * 0.36;
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
    }

    const movedAt = run.moves.at(-1)?.timeMs ?? -1000;
    const elapsed = time - movedAt;
    const stepping = !reduced && !finished && elapsed < 150;
    const frame =
      reduced || finished
        ? 0
        : stepping
          ? 4 + Math.min(3, Math.floor(elapsed / 35))
          : Math.floor(
              (run.status === 'idle' && !paused ? visualNow : time) / 155
            ) % 4;
    const unit = Math.max(1, Math.round(tile / 20));
    const x = px + shove * delta.x;
    const y = py + shove * delta.y;
    const foot = y + tile * 0.31;
    const kit = run.kit;

    this.vfx.drawAfterimages(
      ctx,
      xFor,
      yFor,
      tile,
      unit,
      visualNow,
      art,
      cast.runner,
      reduced,
      finished
    );

    if (kit && !finished) {
      if (kit.adrenalineUntil > time) {
        glow(ctx, x, y, tile * 0.72, '#fde04744');
      }
      if (kit.beaconUntil > time) {
        const pulse = reduced ? 0.65 : 0.4 + 0.4 * Math.sin(visualNow / 95);
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = '#ff2a4b';
        ctx.lineWidth = Math.max(1.5, tile * 0.045);
        ctx.beginPath();
        ctx.arc(x, y, tile * 0.46, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (kit.frostWard) {
        ctx.save();
        ctx.strokeStyle = '#7dd3fc99';
        ctx.lineWidth = Math.max(1.5, tile * 0.04);
        ctx.beginPath();
        ctx.arc(x, y, tile * 0.36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (kit.guardUntil > time || kit.sureFootUntil > time) {
        const tint = kit.guardUntil > time ? '#ffcc74' : '#83dca6';
        ctx.fillStyle = tint;
        ctx.fillRect(x - tile * 0.33, foot, tile * 0.66, unit * 2);
        ctx.fillRect(x - tile * 0.33, foot - tile * 0.25, unit, tile * 0.25);
        ctx.fillRect(
          x + tile * 0.33 - unit,
          foot - tile * 0.25,
          unit,
          tile * 0.25
        );
      }
      if (kit.cue?.kind === 'block' && time - kit.cue.at < 320)
        glow(ctx, x, y, tile * 0.9, '#ffd785cc');
    }
    ctx.fillStyle = '#0008';
    ctx.fillRect(x - unit * 6, foot - unit, unit * 12, unit * 3);
    if (stepping) {
      ctx.fillStyle = '#e9ca9aaa';
      ctx.fillRect(px - unit * 6, py + tile * 0.35, unit * 2, unit * 2);
      ctx.fillRect(px + unit * 5, py + tile * 0.32, unit, unit);
    }
    const playerFlash = this.vfx.actorFlash(visualNow, 'player');
    if (playerFlash)
      glow(ctx, x, foot - tile * 0.25, tile * 0.72, playerFlash + 'dd');

    let pxScale = 1;
    let pyScale = 1;
    if (!reduced && !finished) {
      if (impactAge < 110) {
        const bumpCurve = Math.sin((Math.PI * impactAge) / 110);
        if (delta.x) {
          pxScale = 1 - 0.18 * bumpCurve;
          pyScale = 1 + 0.16 * bumpCurve;
        } else {
          pxScale = 1 + 0.16 * bumpCurve;
          pyScale = 1 - 0.18 * bumpCurve;
        }
      } else if (elapsed >= 0 && elapsed < 95) {
        const stepCurve = Math.sin((Math.PI * elapsed) / 95);
        const moveVec = last ? DELTAS[last] : { x: 0, y: 0 };
        if (moveVec.x) {
          pxScale = 1 + 0.14 * stepCurve;
          pyScale = 1 - 0.1 * stepCurve;
        } else if (moveVec.y) {
          pxScale = 1 - 0.1 * stepCurve;
          pyScale = 1 + 0.14 * stepCurve;
        }
      } else {
        const breathe = Math.sin(visualNow / 240);
        pxScale = 1 - 0.025 * breathe;
        pyScale = 1 + 0.025 * breathe;
      }
    }
    ctx.save();
    ctx.translate(x, foot);
    ctx.scale(pxScale, pyScale);
    if (art)
      drawActor(ctx, art, cast.runner, frame, 0, 0, unit, this.playerLeft);
    else {
      ctx.fillStyle = '#f9ddae';
      ctx.fillRect(-unit * 3, -unit * 15, unit * 6, unit * 6);
      ctx.fillRect(-unit * 4, -unit * 9, unit * 8, unit * 7);
      ctx.fillRect(-unit * 3, -unit * 2, unit * 2, unit * 2);
      ctx.fillRect(unit, -unit * 2, unit * 2, unit * 2);
    }
    ctx.restore();

    if (
      !finished &&
      (time < run.flareUntil || time < run.lockUntil || frozen)
    ) {
      const status = time < run.lockUntil ? '#c691ea' : '#91e8fc';
      ctx.fillStyle = status;
      for (const dir of DIRECTIONS) {
        const { x: dx, y: dy } = DELTAS[dir];
        ctx.fillRect(
          x + dx * tile * 0.31 - unit / 2,
          y + dy * tile * 0.3 - unit / 2,
          unit,
          unit
        );
      }
    }

    this.vfx.drawFloats(ctx, xFor, yFor, tile, width, visualNow);
    ctx.restore();
    this.vfx.drawFlash(ctx, width, visualNow, reduced);

    const combo = activeCombo(run);
    const rushing = Boolean(kit && kit.adrenalineUntil > time);
    const frenzyChase = Boolean(
      exitUnlocked && run.status === 'playing' && warning !== null
    );
    if (!reduced && !paused && !finished && (rushing || combo >= 3 || frenzyChase)) {
      const lineCount = 16;
      const lineColor =
        rushing || combo >= 3
          ? 'rgba(253, 224, 71, 0.24)'
          : 'rgba(255, 70, 94, 0.22)';
      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < lineCount; i++) {
        const theta = (Math.PI * 2 * i) / lineCount + Math.sin(visualNow / 180 + i) * 0.04;
        const inner = width * (0.41 + 0.04 * ((Math.sin(visualNow / 75 + i * 2.1) + 1) / 2));
        const outer = width * 0.68;
        ctx.beginPath();
        ctx.moveTo(center + Math.cos(theta) * inner, center + Math.sin(theta) * inner);
        ctx.lineTo(center + Math.cos(theta) * outer, center + Math.sin(theta) * outer);
        ctx.stroke();
      }
      ctx.restore();
    }

    let callout: {
      text: string;
      border: string;
      color: string;
      bg: string;
    } | null = null;
    if (!finished) {
      if (warned && !frozen) {
        callout = {
          text:
            warned.kind === 'wolf'
              ? CANVAS_TEXT.calloutWolf
              : warned.kind === 'lion'
                ? CANVAS_TEXT.calloutLion
                : CANVAS_TEXT.calloutTiger,
          border: warned.kind === 'lion' ? '#ffc875' : '#ff465e',
          color: warned.kind === 'lion' ? '#fef08a' : '#ffe4e6',
          bg: '#280d16ee',
        };
      } else if (
        run.spawnedAt !== null &&
        time - run.spawnedAt >= 0 &&
        time - run.spawnedAt < 2200
      ) {
        callout = {
          text: CANVAS_TEXT.calloutAwoke,
          border: '#ff6b81',
          color: '#ffe4e6',
          bg: '#230d15e8',
        };
      } else if (
        kit?.cue?.kind === 'unlocked' &&
        time - kit.cue.at >= 0 &&
        time - kit.cue.at < 2600
      ) {
        callout = {
          text: CANVAS_TEXT.calloutUnlocked,
          border: '#38e89e',
          color: '#d1fae5',
          bg: '#0c2119e8',
        };
      }
    }

    if (callout) {
      ctx.save();
      const bFont = Math.max(10, Math.round(width * 0.024));
      ctx.font = canvasFont(bFont);
      const bw = Math.min(width - 20, ctx.measureText(callout.text).width + 18);
      const bh = bFont + 10;
      const bx = (width - bw) / 2;
      const by = 8;
      ctx.fillStyle = callout.bg;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = callout.border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = callout.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(callout.text, width / 2, by + bh / 2 + 0.5, bw - 10);
      ctx.restore();
    }

    if (!finished && combo >= 2 && run.kit) {
      const remain = Math.max(
        0,
        Math.min(1, (run.kit.comboUntil - time) / COMBO_WINDOW_MS)
      );
      const mult = (1 + Math.min(4, combo - 1) * 0.25).toFixed(2);
      const boxW = Math.max(92, width * 0.24);
      const boxH = Math.max(32, width * 0.08);
      const bx = width - boxW - 10;
      const by = callout ? 38 : 10;
      ctx.save();
      ctx.fillStyle = '#130e1ce0';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = combo >= 4 ? '#fde047' : '#f5bb68';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.font = canvasFont(Math.max(10, Math.round(boxH * 0.36)));
      ctx.textAlign = 'center';
      ctx.fillStyle = combo >= 4 ? '#fef08a' : '#f5bb68';
      ctx.fillText(
        combo >= 5
          ? CANVAS_TEXT.feverMax(combo, mult)
          : combo >= 4
            ? CANVAS_TEXT.fever(combo, mult)
            : CANVAS_TEXT.combo(combo, mult),
        bx + boxW / 2,
        by + boxH * 0.56
      );
      const barPad = 5;
      const barH = Math.max(3, boxH * 0.14);
      ctx.fillStyle = '#36293d';
      ctx.fillRect(bx + barPad, by + boxH - barH - 4, boxW - barPad * 2, barH);
      ctx.fillStyle = combo >= 4 ? '#fde047' : '#f59e0b';
      ctx.fillRect(
        bx + barPad,
        by + boxH - barH - 4,
        (boxW - barPad * 2) * remain,
        barH
      );
      ctx.restore();
    }
  }
}
