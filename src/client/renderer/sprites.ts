import { COLORS } from '../../shared/constants.ts';
import type { Run } from '../../shared/engine.ts';
import { coordKey } from '../../shared/maze.ts';
import type { EventType, RelicTier, SignKind } from '../../shared/types.ts';
import { drawStone, type DungeonArt } from './art.ts';
import { canvasFont } from '../locale.ts';

export function glow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string
) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

export function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  ctx.fill();
}

type PixelSpriteSpec = {
  rows: readonly string[];
  palette: Readonly<Record<string, string>>;
};

const SPRITE_CACHE = new Map<string, HTMLCanvasElement | null>();

function getBakedSprite(
  id: string,
  spec: PixelSpriteSpec
): HTMLCanvasElement | null {
  if (SPRITE_CACHE.has(id)) return SPRITE_CACHE.get(id) ?? null;
  if (typeof document === 'undefined') {
    SPRITE_CACHE.set(id, null);
    return null;
  }
  const height = spec.rows.length;
  const width = spec.rows[0]?.length ?? 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const sctx = canvas.getContext('2d');
  if (!sctx) {
    SPRITE_CACHE.set(id, null);
    return null;
  }
  for (let y = 0; y < height; y++) {
    const row = spec.rows[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === '.') continue;
      const fill = spec.palette[ch];
      if (!fill) continue;
      sctx.fillStyle = fill;
      sctx.fillRect(x, y, 1, 1);
    }
  }
  SPRITE_CACHE.set(id, canvas);
  return canvas;
}

type ItemSpriteKey =
  | 'chestGold'
  | 'chestBoon'
  | 'chestCursed'
  | 'flare0'
  | 'flare1'
  | 'stun0'
  | 'stun1'
  | 'mud0'
  | 'mud1'
  | 'signLantern'
  | 'signMud'
  | 'crackedWall';

const ITEM_SPRITES: Readonly<Record<ItemSpriteKey, PixelSpriteSpec>> = {
  chestGold: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      d: '#4a250d',
      b: '#7c3f16',
      l: '#a85b24',
      g: '#d97706',
      y: '#fbbf24',
      h: '#fef3c7',
    },
    rows: [
      '................',
      '................',
      '................',
      '...kkkkkkkkkk...',
      '..kyhllllllgyk..',
      '.kbybllllllbybk.',
      '.kbybbbbbbbbydk.',
      '.kgyggyyyygggyk.',
      '.kdybbykkybbydk.',
      '.kdybbgyygbbydk.',
      '.kdyddddddddydk.',
      '.kggddddddddggk.',
      '..kkkkkkkkkkkk..',
      '...zzzzzzzzzz...',
      '................',
      '................',
    ],
  },
  chestBoon: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      d: '#172554',
      b: '#1d4ed8',
      l: '#3b82f6',
      s: '#cbd5e1',
      c: '#38bdf8',
      h: '#e0f2fe',
    },
    rows: [
      '.......kk.......',
      '......khck......',
      '.....kchhck.....',
      '......kcck......',
      '...kkkkkkkkkk...',
      '..ksbllllllbsk..',
      '.kbsbbbbbbbbsbk.',
      '.kssccshhsccssk.',
      '.kdsddshhsddsdk.',
      '.kdsddsccsddsdk.',
      '.kdsddddddddsdk.',
      '.kssddddddddssk.',
      '..kkkkkkkkkkkk..',
      '...zzzzzzzzzz...',
      '................',
      '................',
    ],
  },
  chestCursed: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      d: '#280711',
      b: '#5c1122',
      l: '#991b1b',
      g: '#9f1239',
      w: '#f1f5f9',
      r: '#ff2a4b',
      c: '#fb7185',
      h: '#ffe4e6',
    },
    rows: [
      '.kwk..r..r..kwk.',
      '.kwwk..rr..kwwk.',
      '..kggkr..rkggk..',
      '...kkkkkkkkkk...',
      '..kdrllllllrdk..',
      '.kbrrrrrrrrrrbk.',
      '.kdrbbbbbbbbrdk.',
      '.kggggrhhrggggk.',
      '.kdgddrhhrddgdk.',
      '.kdgddrccrddgdk.',
      '.kdgddddddddgdk.',
      '.kggddddddddggk.',
      '..kkkkkkkkkkkk..',
      '...zzzzzzzzzz...',
      '................',
      '................',
    ],
  },
  flare0: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      g: '#b45309',
      y: '#f59e0b',
      m: '#475569',
      b: '#0284c7',
      c: '#38bdf8',
      w: '#e0f2fe',
      h: '#ffffff',
    },
    rows: [
      '......kkkk......',
      '.....kgyygk.....',
      '....kggggggk....',
      '...kyyyyyyyyk...',
      '...kmccccccmk...',
      '...kmcwhhwcmk...',
      '...kmcwhhwcmk...',
      '...kmcwwwwcmk...',
      '...kmccccccmk...',
      '...kmbbccbbmk...',
      '...kyyyyyyyyk...',
      '..kggggggggggk..',
      '...kkkkkkkkkk...',
      '...zzzzzzzzzz...',
      '................',
      '................',
    ],
  },
  flare1: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      g: '#b45309',
      y: '#fbbf24',
      m: '#475569',
      b: '#0284c7',
      c: '#22d3ee',
      w: '#e0f2fe',
      h: '#ffffff',
    },
    rows: [
      '......kkkk......',
      '.....kgyygk.....',
      '....kggggggk..c.',
      '...kyyyyyyyyk...',
      '...kmcwccwcmk...',
      '...kmcwhhwcmk...',
      '...kmwwhhwwmk...',
      '...kmccwwccmk...',
      '.c.kmbccccbmk...',
      '...kmbbbbbbmk...',
      '...kyyyyyyyyk...',
      '..kggggggggggk..',
      '...kkkkkkkkkk...',
      '...zzzzzzzzzz...',
      '................',
      '................',
    ],
  },
  stun0: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      m: '#475569',
      s: '#cbd5e1',
      b: '#0891b2',
      c: '#22d3ee',
      h: '#cffafe',
      w: '#ffffff',
    },
    rows: [
      '.......kk.......',
      '......kcck......',
      '.....kcwhck.....',
      '..k..kcwhck..k..',
      '.kwk.kchbck.kwk.',
      '..k..kcbbck..k..',
      '....kcchhcck....',
      '....kccwwcck....',
      '.....kbbbbk.....',
      '....kssbbssk....',
      '....ksmbbmsk....',
      '...ksmmmmmmsk...',
      '....kkkkkkkk....',
      '.....zzzzzz.....',
      '................',
      '................',
    ],
  },
  stun1: {
    palette: {
      k: '#0c0914',
      z: '#05040a99',
      m: '#475569',
      s: '#cbd5e1',
      b: '#0891b2',
      c: '#67e8f9',
      h: '#ecfeff',
      w: '#ffffff',
    },
    rows: [
      '..k....kk....k..',
      '.kwk..kcck..kwk.',
      '..k..kcwhck..k..',
      '.....kchhck.....',
      '.....kcbbck.....',
      '....kcbwwbck....',
      '....kchwwhck....',
      '....kccbbcck....',
      '.....kbbbbk.....',
      '....kssbbssk....',
      '....ksmbbmsk....',
      '...ksmmmmmmsk...',
      '....kkkkkkkk....',
      '.....zzzzzz.....',
      '................',
      '................',
    ],
  },
  mud0: {
    palette: {
      k: '#0c0914',
      d: '#3b124d',
      m: '#7e22ce',
      p: '#c084fc',
      h: '#f5d0fe',
      r: '#fb7185',
    },
    rows: [
      '................',
      '................',
      '....kk..........',
      '...kppk..kkkk...',
      '....kdddddddk...',
      '..kkddmmmmmddk..',
      '.kdddmpphppmddk.',
      '.kddmddddmddmdk.',
      '.kdmdddddmrrmdk.',
      '.kddmmmddmhhmdk.',
      '..kddpdddddddk..',
      '...kddddddddk...',
      '....kkkkkkkk....',
      '................',
      '................',
      '................',
    ],
  },
  mud1: {
    palette: {
      k: '#0c0914',
      d: '#3b124d',
      m: '#9333ea',
      p: '#d8b4fe',
      h: '#fae8ff',
      r: '#ff4d6d',
    },
    rows: [
      '................',
      '.........kk.....',
      '........krrh....',
      '....kk...kk.....',
      '....kdddddddk...',
      '..kkddmdmmmddk..',
      '.kddmmddddmmddk.',
      '.kddmddppddmmdk.',
      '.kdmddpphppdddk.',
      '.kddmmddddmrddk.',
      '..kddddddpdddk..',
      '...kddddddddk...',
      '....kkkkkkkk....',
      '................',
      '................',
      '................',
    ],
  },
  signLantern: {
    palette: {
      k: '#0c0914',
      w: '#6b4226',
      l: '#a46b3e',
      c: '#d97706',
      y: '#fde047',
      h: '#fffbeb',
      b: '#38bdf8',
    },
    rows: [
      '................',
      '.....kkkkkk.....',
      '....kllllllk....',
      '...kllwwwwwlk...',
      '..klwkbbhyhkwk..',
      '..klwkbhyyhkwk..',
      '..kwwkbyyyckwk..',
      '...kkwwwwwwkk...',
      '.....kkkkkk.....',
      '......klwk......',
      '......klwk......',
      '......klwk......',
      '......klwk......',
      '.....kwwwwk.....',
      '......kkkk......',
      '................',
    ],
  },
  signMud: {
    palette: {
      k: '#0c0914',
      w: '#6b4226',
      l: '#a46b3e',
      m: '#a855f7',
      p: '#e879f9',
      h: '#fdf4ff',
      r: '#ef4444',
    },
    rows: [
      '................',
      '.....kkkkkk.....',
      '....kllllllk....',
      '...kllwwwwwlk...',
      '..klwkwmpmwkwk..',
      '..klwkmmphmkwk..',
      '..kwwkmmrmmkwk..',
      '...kkwwwwwwkk...',
      '.....kkkkkk.....',
      '......klwk......',
      '......klwk......',
      '......klwk......',
      '......klwk......',
      '.....kwwwwk.....',
      '......kkkk......',
      '................',
    ],
  },
  crackedWall: {
    palette: {
      k: '#0c0914',
      d: '#282334',
      s: '#474056',
      l: '#6e657f',
      a: '#d97706',
      y: '#fbbf24',
      h: '#fef08a',
    },
    rows: [
      '................',
      '.kkkkkkkkkkkkkk.',
      '.kllllskkkkkllk.',
      '.ksssdkayyhdlsk.',
      '.kdddkyaakkddsk.',
      '.kkkkaykssskkkk.',
      '.ksskyakddddssk.',
      '.kllkyydkkllssk.',
      '.kddksskayyddsk.',
      '.kkkkksskaykkkk.',
      '.kllssddkyydssk.',
      '.kssddddkyyddsk.',
      '.kddddkyaakdddk.',
      '.kddskkhykssddk.',
      '.kkkkkkkkkkkkkk.',
      '................',
    ],
  },
};

function drawBakedItem(
  ctx: CanvasRenderingContext2D,
  key: ItemSpriteKey,
  cx: number,
  cy: number,
  tile: number,
  scale = 0.88
) {
  const sprite = getBakedSprite(key, ITEM_SPRITES[key]);
  if (!sprite) return false;
  const size = Math.max(8, Math.round(tile * scale));
  const prevSmooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    sprite,
    Math.round(cx - size / 2),
    Math.round(cy - size / 2),
    size,
    size
  );
  ctx.imageSmoothingEnabled = prevSmooth;
  return true;
}

export function eventMark(
  ctx: CanvasRenderingContext2D,
  event: EventType,
  x: number,
  y: number,
  tile: number,
  full: boolean,
  time: number,
  tier: RelicTier = 'gold'
) {
  ctx.save();
  const frame = Math.floor(time / 240) % 2;
  const alpha = full ? 1 : 0.38 + 0.09 * Math.sin(time / 250);
  ctx.globalAlpha = alpha;
  if (event === 'mud') {
    if (full) {
      glow(ctx, x, y + tile * 0.04, tile * 0.42, '#9333ea55');
      if (drawBakedItem(ctx, frame === 0 ? 'mud0' : 'mud1', x, y, tile, 0.88)) {
        ctx.restore();
        return;
      }
    }
    ctx.translate(x, y);
    ctx.scale(tile, tile);
    ctx.strokeStyle = full ? COLORS.crack : COLORS.mud;
    ctx.lineWidth = 0.052;
    ctx.beginPath();
    ctx.moveTo(-0.24, 0.14);
    ctx.lineTo(-0.1, -0.12);
    ctx.lineTo(0.08, 0.06);
    ctx.lineTo(0.26, -0.16);
    ctx.moveTo(0.08, 0.06);
    ctx.lineTo(0.15, 0.22);
    ctx.stroke();
  } else if (event === 'relic') {
    const bobPx = full ? Math.round(Math.sin(time / 220) * tile * 0.04) : 0;
    const aura =
      tier === 'boon'
        ? '#38bdf899'
        : tier === 'cursed'
          ? '#ff2a4b99'
          : '#f59e0b88';
    glow(ctx, x, y + bobPx, tile * (full ? 0.56 : 0.35), aura);
    if (full) {
      const spriteKey =
        tier === 'boon'
          ? 'chestBoon'
          : tier === 'cursed'
            ? 'chestCursed'
            : 'chestGold';
      drawBakedItem(ctx, spriteKey, x, y + bobPx, tile, 0.9);
    } else {
      ctx.translate(x, y);
      ctx.scale(tile, tile);
      if (tier === 'boon') {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(0, -0.11);
        ctx.lineTo(0.11, 0);
        ctx.lineTo(0, 0.11);
        ctx.lineTo(-0.11, 0);
        ctx.closePath();
        ctx.fill();
      } else if (tier === 'cursed') {
        ctx.strokeStyle = '#ff2a4b';
        ctx.lineWidth = 0.048;
        ctx.beginPath();
        ctx.moveTo(-0.08, -0.08);
        ctx.lineTo(0.08, 0.08);
        ctx.moveTo(0.08, -0.08);
        ctx.lineTo(-0.08, 0.08);
        ctx.stroke();
      } else {
        dot(ctx, 0, 0, 0.08, COLORS.relic);
      }
    }
  } else if (event === 'flare') {
    const bobPx = full ? Math.round(Math.sin(time / 200) * tile * 0.035) : 0;
    glow(ctx, x, y + bobPx, tile * (full ? 0.46 : 0.35), '#22d3ee88');
    if (full) {
      drawBakedItem(
        ctx,
        frame === 0 ? 'flare0' : 'flare1',
        x,
        y + bobPx,
        tile,
        0.84
      );
    } else {
      ctx.translate(x, y);
      ctx.scale(tile, tile);
      dot(ctx, 0, 0, 0.08, COLORS.tool);
    }
  } else if (event === 'stun') {
    const bobPx = full ? Math.round(Math.sin(time / 190) * tile * 0.035) : 0;
    glow(ctx, x, y + bobPx, tile * (full ? 0.48 : 0.35), '#67e8f999');
    if (full) {
      drawBakedItem(
        ctx,
        frame === 0 ? 'stun0' : 'stun1',
        x,
        y + bobPx,
        tile,
        0.86
      );
    } else {
      ctx.translate(x, y);
      ctx.scale(tile, tile);
      dot(ctx, 0, 0, 0.08, COLORS.tool);
    }
  }
  ctx.restore();
}

export function drawSign(
  ctx: CanvasRenderingContext2D,
  kind: SignKind,
  x: number,
  y: number,
  tile: number
) {
  ctx.save();
  glow(
    ctx,
    x,
    y,
    tile * 0.42,
    kind === 'lantern' ? '#38bdf866' : '#a855f766'
  );
  drawBakedItem(
    ctx,
    kind === 'lantern' ? 'signLantern' : 'signMud',
    x,
    y,
    tile,
    0.86
  );
  ctx.restore();
}

export function drawCrackedWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tile: number,
  ready: boolean,
  reduced: boolean,
  time: number
) {
  ctx.save();
  const pulse = reduced ? 0.85 : 0.65 + 0.35 * Math.sin(time / 150);
  glow(
    ctx,
    x,
    y,
    tile * (ready ? 0.62 : 0.44),
    ready ? '#fbbf2499' : '#f59e0b55'
  );
  drawBakedItem(ctx, 'crackedWall', x, y, tile, 0.96);
  if (ready) {
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(2, tile * 0.065);
    const side = tile * 0.84;
    ctx.strokeRect(x - side / 2, y - side / 2, side, side);
  }
  ctx.restore();
}

export function drawExitGate(
  ctx: CanvasRenderingContext2D,
  art: DungeonArt | null,
  x: number,
  y: number,
  tile: number,
  unlocked: boolean,
  time: number,
  relics = 0,
  goal = 0
) {
  ctx.save();
  const pulse = 0.5 + 0.5 * Math.sin(time / 240);
  glow(
    ctx,
    x,
    y,
    tile * (unlocked ? 0.95 + pulse * 0.15 : 0.7),
    unlocked ? '#38e89e88' : '#f59e0b55'
  );
  if (art) {
    ctx.globalAlpha = unlocked ? 0.96 : 0.72;
    drawStone(ctx, art, 12, x - tile / 2, y - tile / 2, tile);
  }
  ctx.globalAlpha = 1;
  if (!unlocked) {
    // Iron bars across the sealed exit gate.
    ctx.fillStyle = '#1b1420cc';
    const barW = Math.max(2, tile * 0.06);
    for (const offset of [-0.22, 0, 0.22]) {
      ctx.fillRect(
        x + offset * tile - barW / 2,
        y - tile * 0.36,
        barW,
        tile * 0.72
      );
    }
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x - tile * 0.12, y - tile * 0.14, tile * 0.24, tile * 0.18);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(2, tile * 0.055);
    ctx.beginPath();
    ctx.arc(x, y - tile * 0.14, tile * 0.085, Math.PI, 0);
    ctx.stroke();
    if (goal > 0) {
      ctx.font = canvasFont(Math.max(9, Math.round(tile * 0.2)));
      ctx.textAlign = 'center';
      ctx.fillStyle = '#09070e';
      ctx.fillText(`${relics}/${goal}`, x + 1, y + tile * 0.28 + 1);
      ctx.fillStyle = '#fde68a';
      ctx.fillText(`${relics}/${goal}`, x, y + tile * 0.28);
    }
  } else {
    const inset = tile * 0.38;
    ctx.strokeStyle = `rgba(128, 245, 190, ${0.55 + 0.35 * pulse})`;
    ctx.lineWidth = Math.max(2, tile * 0.05);
    ctx.strokeRect(x - inset, y - inset, inset * 2, inset * 2);
  }
  ctx.restore();
}

export function buildGround(maze: Run['maze'], art: DungeonArt | null) {
  const ground = document.createElement('canvas');
  const unit = 16;
  ground.width = ground.height = maze.size * unit;
  const ctx = ground.getContext('2d', { alpha: false });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  for (const row of maze.grid) {
    for (const cell of row) {
      const { x, y } = cell;
      const path = cell.kind === 'path';
      const seed = (x * 23 + y * 59 + x * y * 7) % 47;
      const texture = path
        ? seed < 28
          ? 0
          : seed % 8
        : seed < 37
          ? 8
          : y % 3 === 0
            ? 9
            : 10;
      ctx.fillStyle = path ? '#414657' : '#222430';
      ctx.fillRect(x * unit, y * unit, unit, unit);
      if (art) drawStone(ctx, art, texture, x * unit, y * unit, unit);
      if (path) {
        const theme = maze.roomThemes?.[coordKey(cell)];
        if (theme === 'vault') {
          ctx.fillStyle = '#f59e0b1a';
          ctx.fillRect(x * unit, y * unit, unit, unit);
          ctx.fillStyle = '#fbbf242a';
          ctx.fillRect(x * unit + 2, y * unit + 2, 2, 2);
          ctx.fillRect(x * unit + unit - 4, y * unit + unit - 4, 2, 2);
        } else if (theme === 'mire') {
          ctx.fillStyle = '#a855f71a';
          ctx.fillRect(x * unit, y * unit, unit, unit);
        } else if (theme === 'hub') {
          ctx.fillStyle = '#38bdf818';
          ctx.fillRect(x * unit, y * unit, unit, unit);
        }
        ctx.fillStyle = '#0606104b';
        ctx.fillRect(x * unit, y * unit, unit, unit);
      }
    }
  }
  return ground;
}
