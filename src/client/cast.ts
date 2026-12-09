import { fnv1a, mulberry32 } from '../shared/prng.ts';
import {
  RUNNERS,
  HUNTERS,
  type Runner,
  type Hunter,
  type Cast,
} from '../shared/loadout.ts';
import { localizeActorName } from './locale.ts';
export type { Runner, Hunter, Cast } from '../shared/loadout.ts';

export function chooseCast(seed: string): Cast {
  const random = mulberry32(fnv1a(seed));
  return {
    runner: RUNNERS[Math.floor(random() * RUNNERS.length)]!,
    hunter: HUNTERS[Math.floor(random() * HUNTERS.length)]!,
  };
}

export function castName(actor: Runner | Hunter): string {
  return localizeActorName(actor);
}

export const ACTOR_ROW: Record<Runner | Hunter, number> = {
  knight: 0,
  delver: 2,
  wolf: 4,
  lion: 5,
  tiger: 6,
};

export function restoreCast(value: unknown, seed: string): Cast {
  if (
    !value ||
    typeof value !== 'object' ||
    !('runner' in value) ||
    !('hunter' in value)
  )
    return chooseCast(seed);
  const legacy: Record<string, Runner> = {
    cat: 'knight',
    hamster: 'delver',
  };
  const candidate =
    typeof value.runner === 'string'
      ? (legacy[value.runner] ?? value.runner)
      : undefined;
  const runner = RUNNERS.find((name) => name === candidate);
  const hunter = HUNTERS.find((name) => name === value.hunter);
  return runner && hunter ? { runner, hunter } : chooseCast(seed);
}
