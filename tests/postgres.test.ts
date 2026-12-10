import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { PostgresStore, createLimiter } from "../src/index.js";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("PostgresStore", () => {
  const sql = postgres(url ?? "", { max: 8, prepare: false });
  const stores = new PostgresStore(sql);

  beforeAll(async () => {
    await stores.migrate();
  });

  afterAll(async () => {
    await sql.end();
  });

  it("admits exactly `limit` of 50 concurrent requests", async () => {
    const key = `burst:${randomUUID()}`;
    const limiter = createLimiter(stores, { limit: 5, windowMs: 60_000 });

    const decisions = await Promise.all(
      Array.from({ length: 50 }, () => limiter.check(key)),
    );

    const allowed = decisions.filter((d) => d.allowed).length;
    expect(allowed).toBe(5);

    const rows = await sql`select count(*)::int as count from rate_limit_hits where key = ${key}`;
    expect(rows[0]!.count).toBe(5);
    await stores.reset(key);
  });

  it("shares one window across two store instances", async () => {
    const key = `shared:${randomUUID()}`;
    const other = new PostgresStore(postgres(url ?? "", { max: 4, prepare: false }));
    const time = 1_000_000;
    const a = createLimiter(stores, { limit: 3, windowMs: 10_000, now: () => time });
    const b = createLimiter(other, { limit: 3, windowMs: 10_000, now: () => time });

    expect((await a.check(key)).allowed).toBe(true);
    expect((await b.check(key)).allowed).toBe(true);
    expect((await a.check(key)).allowed).toBe(true);
    expect((await b.check(key)).allowed).toBe(false);

    await stores.reset(key);
    await other.reset(key);
  });

  it("drops hits that fall out of the window", async () => {
    const key = `slide:${randomUUID()}`;
    let now = 2_000_000;
    const limiter = createLimiter(stores, { limit: 2, windowMs: 1_000, now: () => now });

    expect((await limiter.check(key)).allowed).toBe(true);
    now += 500;
    expect((await limiter.check(key)).allowed).toBe(true);
    expect((await limiter.check(key)).allowed).toBe(false);

    now += 600;
    expect((await limiter.check(key)).allowed).toBe(true);

    await stores.reset(key);
    const rows = await sql`select count(*)::int as count from rate_limit_hits where key = ${key}`;
    expect(rows[0]!.count).toBe(0);
  });
});
