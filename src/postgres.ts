import type { Sql } from "postgres";
import type { Decision, Store } from "./types.js";

export const SCHEMA = `
create table if not exists rate_limit_hits (
  key text not null,
  ts  bigint not null
);
create index if not exists rate_limit_hits_key_ts on rate_limit_hits (key, ts);
`;

/**
 * Sliding window shared by every process that can reach the same database.
 *
 * The whole operation runs in one transaction behind a per-key advisory lock:
 * without it, two concurrent requests both read "4 of 5 used" and both get in.
 */
export class PostgresStore implements Store {
  constructor(private readonly sql: Sql) {}

  async migrate(): Promise<void> {
    await this.sql.unsafe(SCHEMA);
  }

  async hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<Decision> {
    const cutoff = nowMs - windowMs;

    return this.sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      await tx`delete from rate_limit_hits where key = ${key} and ts <= ${cutoff}`;

      const [row] = await tx<{ count: number; oldest: number | null }[]>`
        select count(*)::int as count, min(ts)::bigint as oldest
        from rate_limit_hits where key = ${key}
      `;
      const used = row?.count ?? 0;
      const oldest = row?.oldest === null || row?.oldest === undefined ? null : Number(row.oldest);

      if (used >= limit) {
        return {
          allowed: false,
          remaining: 0,
          resetAt: (oldest ?? nowMs) + windowMs,
          limit,
        };
      }

      await tx`insert into rate_limit_hits (key, ts) values (${key}, ${nowMs})`;
      return {
        allowed: true,
        remaining: limit - used - 1,
        resetAt: (oldest ?? nowMs) + windowMs,
        limit,
      };
    }) as Promise<Decision>;
  }

  async reset(key: string): Promise<void> {
    await this.sql`delete from rate_limit_hits where key = ${key}`;
  }
}
