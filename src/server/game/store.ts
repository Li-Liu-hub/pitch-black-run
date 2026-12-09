import type { RedisClient, TxClientLike } from '@devvit/web/server';
import {
  DAILY_RETENTION_MS,
  DAY_MS,
  GRACE_MS,
  SECOND_MS,
} from '../../shared/constants.ts';

export type Store = Pick<
  RedisClient,
  'get' | 'hGet' | 'hGetAll' | 'watch' | 'zRange' | 'zCard'
>;
export type Writes = Pick<
  TxClientLike,
  'set' | 'hSet' | 'hDel' | 'del' | 'zAdd' | 'expire'
>;
export type Mutation<T> = { value: T; write?: (tx: Writes) => Promise<void> };

export const dailyKey = (date: string, name: string) =>
  `pbr:daily:${date}:${name}`;
export const userKey = (date: string, userId: string) =>
  dailyKey(date, `user:${userId}`);
export const runKey = (userId: string, date: string, id: string) =>
  `pbr:run:${userId}:${date}:${id}`;
export const graceEnd = (date: string) => Date.parse(date) + DAY_MS + GRACE_MS;
export const runExpiration = (date: string) =>
  new Date(graceEnd(date) + DAY_MS);
export const dailyExpiration = (date: string) =>
  new Date(Date.parse(date) + DAILY_RETENTION_MS);
export const dailyTtl = (date: string, now: number) =>
  Math.max(1, Math.ceil((dailyExpiration(date).getTime() - now) / SECOND_MS));

export function parseStored<T>(raw: string | undefined, fallback: T): T {
  return raw === undefined ? fallback : JSON.parse(raw);
}

export async function mutate<T>(
  store: Store,
  keys: string[],
  plan: () => Promise<Mutation<T>>
): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const tx = await store.watch(...keys);
    let transaction = false;
    let executionSent = false;
    try {
      const { value, write } = await plan();
      if (!write) {
        await tx.unwatch();
        return value;
      }
      await tx.multi();
      transaction = true;
      await write(tx);
      executionSent = true;
      const result = await tx.exec();
      if (result.length > 0) return value;
    } catch (error) {
      // Devvit can surface a WATCH conflict as a rejected Exec RPC.
      if (
        executionSent &&
        error instanceof Error &&
        'code' in error &&
        error.code === 2 &&
        'details' in error &&
        error.details === 'redis: transaction failed'
      )
        continue;
      if (!executionSent) {
        try {
          if (transaction) await tx.discard();
          else await tx.unwatch();
        } catch {
          // Preserve the original request error if cleanup also fails.
        }
      }
      throw error;
    }
  }
  throw new Error('Concurrent updates exceeded the retry limit');
}
