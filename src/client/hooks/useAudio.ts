import { useCallback, useEffect, useState } from 'react';
import type { Run } from '../../shared/engine.ts';
import { MazeAudio } from '../audio/synth.ts';

function initialMute() {
  try {
    return localStorage.getItem('pbr:muted') === '1';
  } catch {
    return false;
  }
}

export function useAudio(
  run: Run | null,
  timeMs: number,
  period: number | null,
  paused: boolean
) {
  const [audio] = useState(() => new MazeAudio());
  const [muted, setMuted] = useState(initialMute);
  const steps = run?.moves.length;
  const status = run?.status;
  useEffect(() => {
    const unlock = (event: Event) => {
      if (event.isTrusted && !document.hidden) audio.unlock();
    };
    const silence = () => {
      if (document.hidden) audio.stop();
    };
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('pointerup', unlock, true);
    document.addEventListener('visibilitychange', silence);
    return () => {
      window.removeEventListener('keydown', unlock, true);
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('pointerup', unlock, true);
      document.removeEventListener('visibilitychange', silence);
      audio.close();
    };
  }, [audio]);

  useEffect(() => {
    if (muted || paused) return;
    const select = (event: MouseEvent) => {
      if (
        event.isTrusted &&
        event.target instanceof Element &&
        event.target.closest('button:not(.direction):not([aria-pressed])')
      )
        audio.select();
    };
    window.addEventListener('click', select);
    return () => window.removeEventListener('click', select);
  }, [audio, muted, paused]);

  useEffect(() => {
    audio.update(run, period, muted || paused);
  }, [audio, run, timeMs, steps, status, period, muted, paused]);

  const bump = useCallback(() => {
    if (!muted && !paused && !document.hidden) audio.bump();
  }, [audio, muted, paused]);
  return {
    muted,
    bump,
    toggle: () => {
      if (!muted) audio.stop();
      setMuted(!muted);
      try {
        localStorage.setItem('pbr:muted', muted ? '0' : '1');
      } catch {
        /* This session keeps the selected setting. */
      }
    },
  };
}
