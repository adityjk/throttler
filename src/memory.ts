import type { Decision, Store } from "./types.js";

/**
 * In-process sliding window. Correct inside one process, and only there:
 * two processes mean two windows. Use the Postgres store when that matters.
 */
export class MemoryStore implements Store {
  private readonly hits = new Map<string, number[]>();

  async hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<Decision> {
    const cutoff = nowMs - windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((timestamp) => timestamp > cutoff);

    if (recent.length >= limit) {
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        resetAt: recent[0]! + windowMs,
        limit,
      };
    }

    recent.push(nowMs);
    this.hits.set(key, recent);

    return {
      allowed: true,
      remaining: limit - recent.length,
      resetAt: recent[0]! + windowMs,
      limit,
    };
  }

  async reset(key: string): Promise<void> {
    this.hits.delete(key);
  }

  /** Test seam: how many keys the store is holding on to. */
  get size(): number {
    return this.hits.size;
  }
}
