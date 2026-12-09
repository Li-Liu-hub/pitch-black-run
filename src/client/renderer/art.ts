// Sprite sheets:
// - actors.png rows 0-3 & stone.png: DungeonTileset II v1.7 by 0x72 (GrafxKid palette), CC0 1.0.
// - actors.png rows 4-6 (wolf, lion, tiger): DawnLike v1.81 by DragonDePlatino with DawnBringer's palette,
//   CC BY 4.0 (extracted and mirrored). See docs/credits.md and docs/licenses/DawnLike-CC-BY-4.0.txt.
import actorUrl from '../assets/actors.png';
import stoneUrl from '../assets/stone.png';
import { ACTOR_ROW, type Runner, type Hunter } from '../cast.ts';

export type DungeonArt = { actors: HTMLImageElement; stone: HTMLImageElement };
let loading: Promise<DungeonArt> | undefined;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

export function loadArt() {
  loading ??= Promise.all([loadImage(actorUrl), loadImage(stoneUrl)])
    .then(([actors, stone]) => ({ actors, stone }))
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

export function drawActor(
  ctx: CanvasRenderingContext2D,
  art: DungeonArt,
  actor: Runner | Hunter,
  frame: number,
  x: number,
  footY: number,
  unit: number,
  left: boolean
) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(footY));
  if (left) ctx.scale(-1, 1);
  ctx.drawImage(
    art.actors,
    frame * 16,
    ACTOR_ROW[actor] * 24,
    16,
    24,
    -8 * unit,
    -24 * unit,
    16 * unit,
    24 * unit
  );
  ctx.restore();
}

export function drawStone(
  ctx: CanvasRenderingContext2D,
  art: DungeonArt,
  index: number,
  left: number,
  top: number,
  size: number
) {
  const x = Math.round(left);
  const y = Math.round(top);
  ctx.drawImage(
    art.stone,
    (index % 8) * 16,
    Math.floor(index / 8) * 16,
    16,
    16,
    x,
    y,
    Math.round(left + size) - x,
    Math.round(top + size) - y
  );
}
