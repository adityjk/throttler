import { MemoryStore } from "./memory.js";
import { PostgresStore } from "./postgres.js";
import type { Limiter, LimiterOptions, Store } from "./types.js";

export type { Decision, Limiter, LimiterOptions, Store } from "./types.js";
export { MemoryStore } from "./memory.js";
export { PostgresStore, SCHEMA } from "./postgres.js";

/** Binds a store to one policy so callers only pass the key. */
export function createLimiter(store: Store, options: LimiterOptions): Limiter {
  if (options.limit <= 0) throw new RangeError("limit must be greater than zero");
  if (options.windowMs <= 0) throw new RangeError("windowMs must be greater than zero");

  const clock = options.now ?? Date.now;

  return {
    check(key: string) {
      return store.hit(key, options.limit, options.windowMs, clock());
    },
    reset(key: string) {
      return store.reset(key);
    },
  };
}
