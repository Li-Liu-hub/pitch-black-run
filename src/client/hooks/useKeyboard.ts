import { useEffect, useEffectEvent } from 'react';
import type { Direction } from '../../shared/types.ts';
import type { Ability } from '../../shared/loadout.ts';
import { isEditing, keyboardDirection } from '../input.ts';

export function useKeyboard(
  move: (direction: Direction) => void,
  replay: () => void,
  enabled: boolean,
  cadence: number,
  activate?: (ability: Ability) => void,
  onPause?: () => void
) {
  const onReplay = useEffectEvent(replay);
  const pauseHandler = useEffectEvent(() => {
    if (!onPause) return false;
    onPause();
    return true;
  });
  const nextDelay = useEffectEvent(() => cadence);
  const onAbility = useEffectEvent((event: KeyboardEvent): boolean => {
    if (!activate) return false;
    const ability =
      event.code === 'Space' || event.key === ' '
        ? 'skill'
        : event.code === 'KeyQ'
          ? 'flare'
          : event.code === 'KeyE'
            ? 'flash'
            : null;
    if (!ability) return false;
    if (!event.repeat) activate(ability);
    return true;
  });
  useEffect(() => {
    if (!enabled) return;
    const held = new Map<string, Direction>();
    let repeat = 0;
    const clear = () => {
      window.clearTimeout(repeat);
      held.clear();
    };
    const perform = () => {
      const direction = [...held.values()].at(-1);
      if (direction && !document.hidden && !isEditing(document.activeElement))
        move(direction);
    };
    const repeatMove = () => {
      perform();
      repeat = window.setTimeout(repeatMove, nextDelay());
    };
    const onDown = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        isEditing(event.target)
      )
        return;
      const direction = keyboardDirection(event.key);
      if (direction) {
        event.preventDefault();
        if (event.repeat) return;
        held.set(event.code || event.key, direction);
        window.clearTimeout(repeat);
        repeatMove();
      } else if (onAbility(event)) {
        event.preventDefault();
      } else if (
        (event.key === 'Escape' || event.key.toLowerCase() === 'p') &&
        !event.repeat &&
        pauseHandler()
      ) {
        event.preventDefault();
      } else if (event.key.toLowerCase() === 'r' && !event.repeat) {
        onReplay();
      }
    };
    const onUp = (event: KeyboardEvent) => {
      held.delete(event.code || event.key);
      if (!held.size) window.clearTimeout(repeat);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    return () => {
      clear();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
    };
  }, [enabled, move]);
}
