import { Hono } from 'hono';
import { gameRoutes } from '../../src/server/routes/game.ts';
import type { Identity } from '../../src/server/game/daily.ts';

type Member = { member: string; score: number };
type Value = string | Map<string, string> | Member[];

export class MemoryRedis {
  data = new Map<string, Value>();
  versions = new Map<string, number>();
  commits = 0;
  conflicts = 0;
  throwOnConflict = false;
  failBefore = false;
  failAfter = false;
  beforeCommit: (() => Promise<void>) | null = null;

  async get(key: string) {
    const value = this.data.get(key);
    return typeof value === 'string' ? value : undefined;
  }
  async hGet(key: string, field: string) {
    return (await this.hGetAll(key))[field];
  }
  async hGetAll(key: string) {
    const hash = this.data.get(key);
    return hash instanceof Map ? Object.fromEntries(hash) : {};
  }
  async zCard(key: string) {
    const rows = this.data.get(key);
    return Array.isArray(rows) ? rows.length : 0;
  }
  async zRange(
    key: string,
    start: number,
    stop: number,
    options?: { reverse?: boolean }
  ) {
    const values = this.data.get(key);
    if (!Array.isArray(values)) return [];
    const order = [...values].sort(
      (a, b) =>
        a.score - b.score ||
        (a.member === b.member ? 0 : a.member < b.member ? -1 : 1)
    );
    if (options?.reverse) order.reverse();
    return order.slice(start, stop < 0 ? order.length + stop + 1 : stop + 1);
  }
  write(key: string, value?: Value) {
    if (value === undefined) this.data.delete(key);
    else this.data.set(key, value);
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
  }
  async watch(...keys: string[]) {
    const versions = keys.map((key) => this.versions.get(key));
    const actions: (() => void)[] = [];
    const tx = {
      multi: async () => {},
      discard: async () => {
        actions.length = 0;
      },
      unwatch: async () => {},
      exec: async () => {
        await this.beforeCommit?.();
        if (
          keys.some((key, index) => this.versions.get(key) !== versions[index])
        ) {
          this.conflicts++;
          if (this.throwOnConflict)
            throw Object.assign(
              new Error('2 UNKNOWN: redis: transaction failed'),
              {
                code: 2,
                details: 'redis: transaction failed',
              }
            );
          return [];
        }
        if (this.failBefore) {
          this.failBefore = false;
          throw new Error('simulated Redis write failure');
        }
        for (const action of actions) action();
        this.commits++;
        if (this.failAfter) {
          this.failAfter = false;
          throw new Error('simulated lost response after commit');
        }
        return actions.map(() => true);
      },
      set: async (key: string, raw: string) => {
        actions.push(() => this.write(key, raw));
        return tx;
      },
      hSet: async (key: string, fields: Record<string, string>) => {
        actions.push(() => {
          const hash = this.data.get(key);
          this.write(
            key,
            new Map([
              ...(hash instanceof Map ? hash : []),
              ...Object.entries(fields),
            ])
          );
        });
        return tx;
      },
      hDel: async (key: string, fields: string[]) => {
        actions.push(() => {
          const hash = this.data.get(key);
          if (hash instanceof Map)
            this.write(
              key,
              new Map([...hash].filter(([field]) => !fields.includes(field)))
            );
        });
        return tx;
      },
      del: async (...keysToDelete: string[]) => {
        actions.push(() => {
          for (const key of keysToDelete) this.write(key);
        });
        return tx;
      },
      expire: async () => {
        actions.push(() => {});
        return tx;
      },
      zAdd: async (key: string, ...members: Member[]) => {
        actions.push(() => {
          const old = this.data.get(key);
          this.write(key, [
            ...(Array.isArray(old)
              ? old.filter(
                  (row) => !members.some((m) => m.member === row.member)
                )
              : []),
            ...members,
          ]);
        });
        return tx;
      },
    };
    return tx;
  }
}

export function twoCommitsMeet(store: MemoryRedis) {
  let arrival = 0;
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  store.beforeCommit = async () => {
    if (++arrival === 2) {
      store.beforeCommit = null;
      release();
    }
    await gate;
  };
}

export const DATE = '2026-01-01';
export const alice = { userId: 't2_alice', username: 'Alice' };
export const bob = { userId: 't2_bob', username: 'Bob' };

export function fixture(
  store = new MemoryRedis(),
  allowPlay?: (player: Identity) => Promise<boolean>
) {
  let now = Date.parse(DATE);
  function client(identity: Identity | null = alice) {
    const app = new Hono().route(
      '/api',
      gameRoutes(
        { store, now: () => now, identity: async () => identity },
        allowPlay
      )
    );
    return async (route: string, method = 'GET', payload?: unknown) =>
      app.request(`/api${route}`, {
        method,
        ...(payload === undefined
          ? {}
          : {
              body: JSON.stringify(payload),
              headers: { 'content-type': 'application/json' },
            }),
      });
  }
  return {
    store,
    client,
    setTime: (instant: string) => {
      now = Date.parse(instant);
    },
  };
}

export type TestClient = ReturnType<ReturnType<typeof fixture>['client']>;
export async function begin(client: TestClient, id: string, dateKey = DATE) {
  const response = await client('/run/start', 'POST', {
    dateKey,
    clientRunId: id,
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

export const completion = (runId: string, dateKey = DATE) => ({
  runId,
  dateKey,
  steps: 18,
  relics: 3,
  timeMs: 28400,
});
export const death = (runId: string, dateKey = DATE) => ({
  runId,
  dateKey,
  steps: 4,
  relics: 0,
  timeMs: 4800,
  x: 1,
  y: 1,
});
