import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import type { Run } from '../../shared/engine.ts';
import type { Direction } from '../../shared/types.ts';
import { castName, type Cast } from '../cast.ts';
import { pointerDirection } from '../input.ts';
import { GAME_TEXT } from '../locale.ts';
import { loadArt } from '../renderer/art.ts';
import { MazePainter, type WallHit } from '../renderer/paint.ts';

type PointerStart = { x: number; y: number; id: number };

type CanvasProps = {
  run: Run;
  move: (direction: Direction) => void;
  warning: number | null;
  warningAngle: number | null;
  cast: Cast;
  wallHit: WallHit | null;
  paused: boolean;
  reducedMotion?: boolean;
  subscribeFrame: (draw: () => void) => () => void;
};

export function MazeCanvas({
  run,
  move,
  warning,
  warningAngle,
  cast,
  wallHit,
  paused,
  reducedMotion = false,
  subscribeFrame,
}: CanvasProps) {
  const surface = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<PointerStart | null>(null);
  const redraw = useRef<(() => void) | null>(null);
  const cssWidth = useRef(0);
  const useReducedMotion = useRef(false);
  const reducedProp = useRef(Boolean(reducedMotion));
  const [painter] = useState(() => new MazePainter());
  const [art, setArt] = useState<Awaited<ReturnType<typeof loadArt>> | null>(
    null
  );
  const animation =
    run.status === 'caught'
      ? 'caught'
      : run.spawnedAt !== null
        ? 'spawned'
        : 'idle';

  useLayoutEffect(() => {
    const canvas = surface.current;
    const context = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !context) return;
    const paint = () => {
      const width = cssWidth.current;
      const pixels = Math.round(
        Math.min(1080, width * Math.min(window.devicePixelRatio, 1.5))
      );
      if (!pixels) return;
      if (canvas.width !== pixels || canvas.height !== pixels) {
        canvas.width = pixels;
        canvas.height = pixels;
      }
      context.setTransform(pixels / width, 0, 0, pixels / width, 0, 0);
      painter.draw(
        context,
        width,
        run,
        warning,
        warningAngle,
        useReducedMotion.current || reducedProp.current,
        cast,
        art,
        wallHit,
        paused
      );
    };
    redraw.current = paint;
    paint();
  });

  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    let active = true;
    void loadArt()
      .then((loaded) => {
        if (active) setArt(loaded);
      })
      .catch(() => {});
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => {
      useReducedMotion.current = preference.matches;
      redraw.current?.();
    };
    updatePreference();
    preference.addEventListener('change', updatePreference);
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      cssWidth.current = entry.contentRect.width;
      redraw.current?.();
    });
    observer.observe(canvas);
    const unsub = subscribeFrame(() => redraw.current?.());
    return () => {
      active = false;
      observer.disconnect();
      preference.removeEventListener('change', updatePreference);
      unsub();
    };
  }, [subscribeFrame]);

  useEffect(() => {
    reducedProp.current = Boolean(reducedMotion);
    redraw.current?.();
  }, [reducedMotion]);

  const idle = run.status === 'idle' && !paused;
  useEffect(() => {
    if (!idle) return;
    const frame = window.setInterval(() => {
      if (
        !useReducedMotion.current &&
        !reducedProp.current &&
        !document.hidden
      )
        redraw.current?.();
    }, 155);
    return () => window.clearInterval(frame);
  }, [idle]);

  useEffect(() => {
    if (
      !idle ||
      !wallHit ||
      wallHit.run !== run ||
      useReducedMotion.current ||
      reducedMotion
    )
      return;
    let frame: number;
    const paintImpact = (now: number) => {
      redraw.current?.();
      if (now - wallHit.at < 175) frame = requestAnimationFrame(paintImpact);
    };
    frame = requestAnimationFrame(paintImpact);
    return () => cancelAnimationFrame(frame);
  }, [idle, reducedMotion, run, wallHit]);

  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0 || pointer.current) return;
    pointer.current = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function up(event: PointerEvent<HTMLCanvasElement>) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    pointer.current = null;
    const direction = pointerDirection(
      start,
      { x: event.clientX, y: event.clientY },
      event.currentTarget.getBoundingClientRect(),
      run.maze,
      run.player,
      run.rules.VIEWPORT_TILES,
      run.rules.SWIPE_THRESHOLD_PX,
      painter.origin
    );
    if (direction) move(direction);
  }

  const label = GAME_TEXT.canvasAria(
    castName(cast.runner),
    run.monster ? castName(cast.hunter) : null
  );
  return (
    <canvas
      ref={surface}
      className="maze-canvas"
      data-animation={animation}
      data-run-status={run.status}
      tabIndex={0}
      aria-label={label}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={() => {
        pointer.current = null;
      }}
      onLostPointerCapture={() => {
        pointer.current = null;
      }}
    />
  );
}
