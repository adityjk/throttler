import { describe, expect, it } from "vitest";
import { MemoryStore, createLimiter } from "../src/index.js";

function clock(start = 1_000_000) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe("MemoryStore", () => {
  it("allows exactly `limit` hits, then denies", async () => {
    const time = clock();
    const limiter = createLimiter(new MemoryStore(), { limit: 3, windowMs: 1000, now: time.now });

    const decisions = [];
    for (let i = 0; i < 4; i++) decisions.push(await limiter.check("ip:1"));

    expect(decisions.map((d) => d.allowed)).toEqual([true, true, true, false]);
    expect(decisions[2]!.remaining).toBe(0);
    expect(decisions[3]!.remaining).toBe(0);
  });

  it("slides: hits leave the window one by one", async () => {
    const time = clock();
    const limiter = createLimiter(new MemoryStore(), { limit: 2, windowMs: 1000, now: time.now });

    await limiter.check("k");
    time.advance(400);
    await limiter.check("k");
    expect((await limiter.check("k")).allowed).toBe(false);

    time.advance(599); // first hit still inside the window (999ms old)
    expect((await limiter.check("k")).allowed).toBe(false);

    time.advance(2); // first hit is now 1001ms old and drops out
    const after = await limiter.check("k");
    expect(after.allowed).toBe(true);
    expect(after.remaining).toBe(0);
  });

  it("keeps counters isolated per key", async () => {
    const limiter = createLimiter(new MemoryStore(), { limit: 1, windowMs: 1000, now: () => 0 });
    expect((await limiter.check("a")).allowed).toBe(true);
    expect((await limiter.check("b")).allowed).toBe(true);
    expect((await limiter.check("a")).allowed).toBe(false);
  });

  it("reset forgets a key", async () => {
    const store = new MemoryStore();
    const limiter = createLimiter(store, { limit: 1, windowMs: 1000, now: () => 0 });
    await limiter.check("k");
    await limiter.reset("k");
    expect((await limiter.check("k")).allowed).toBe(true);
    expect(store.size).toBe(1);
  });

  it("reports when the window frees up", async () => {
    const time = clock(5_000);
    const limiter = createLimiter(new MemoryStore(), { limit: 1, windowMs: 2000, now: time.now });
    const first = await limiter.check("k");
    expect(first.resetAt).toBe(7_000);
  });

  it("rejects a policy that can never allow anything", () => {
    expect(() => createLimiter(new MemoryStore(), { limit: 0, windowMs: 1000 })).toThrow(RangeError);
    expect(() => createLimiter(new MemoryStore(), { limit: 1, windowMs: 0 })).toThrow(RangeError);
  });
});
