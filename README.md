# throttler

Sliding-window rate limiting for Node/TypeScript, with two stores: one for a single process, one shared through Postgres.

```ts
import { createLimiter, MemoryStore } from "throttler";

const limiter = createLimiter(new MemoryStore(), { limit: 5, windowMs: 60_000 });

const decision = await limiter.check("ip:203.0.113.7");
// { allowed: false, remaining: 0, resetAt: 1720000000000, limit: 5 }
```

## Why a sliding window

A fixed window (`limit per calendar minute`) lets a caller send the full limit at 00:59 and the full limit again at 01:00 — double the intended rate at the boundary. A sliding window keeps the timestamps of recent hits and counts those inside `now - windowMs`, so the boundary does not exist.

The cost is memory: one row (or one array entry) per admitted request inside the window. That trade is stated below rather than hidden.

## Two stores, one interface

| Store | Correctness | Use when |
| --- | --- | --- |
| `MemoryStore` | single process only | one instance, or tests |
| `PostgresStore` | shared by every process that can reach the database | more than one instance |

Both implement `hit(key, limit, windowMs, nowMs)` and `reset(key)`; `createLimiter` binds a policy so callers only pass a key.

## The part that is easy to get wrong

Two concurrent requests must not both read "4 of 5 used" and both get in. `PostgresStore` wraps count-and-insert in one transaction behind a per-key advisory lock:

```sql
select pg_advisory_xact_lock(hashtextextended($key, 0));
delete from rate_limit_hits where key = $key and ts <= $cutoff;
select count(*), min(ts) from rate_limit_hits where key = $key;
insert into rate_limit_hits (key, ts) values ($key, $now);
```

Proof, not a claim: with the lock removed, the concurrency test fails —

```
× admits exactly `limit` of 50 concurrent requests
→ expected 11 to be 5
```

50 parallel calls against a limit of 5 admitted **11**. With the lock in place, exactly 5.

## Install and run

```bash
npm install
npm run ci                          # typecheck + tests (Postgres tests need DATABASE_URL)

cp .env.example .env                # point it at a database you can write to
export DATABASE_URL=postgres://...
npm run ci                          # now includes the three Postgres tests
```

The Postgres tests create their own table (`PostgresStore.migrate()`), use random keys, and clean up after themselves.

## Tests

Nine tests, no mocking of the thing under test:

- **memory**: exact limit, one-by-one slide, per-key isolation, reset, `resetAt`, invalid policies
- **postgres**: 50 concurrent calls admit exactly 5, one window shared by two store instances, expired hits drop out

The clock is injected everywhere, so a 60-second window is tested in milliseconds instead of taking a minute.

## Known limits

- **Cleanup is a cron, not a background thread.** Expired rows are removed for a key when that key is used again, and `store.purgeOlderThan(maxWindowMs)` sweeps everything else — call it from cron (`delete from rate_limit_hits where ts <= now - max_window`). Nothing calls it for you.
- **Advisory locks serialise per key.** That is correct, and it is also the throughput ceiling for a hot key: every hit for one key queues behind the previous one.
- **No Redis backend.** Postgres was the point — one less service to run — but a Redis store with `ZADD`/`ZREMRANGEBYSCORE` would be faster.
- **No HTTP middleware yet.** The library returns a decision; wiring it into Express/Next is the caller's job.
- **Millisecond integers, not `timestamptz`.** Deliberate: no timezone or rounding surprises, and it makes the tests deterministic.
- Not published to npm. The package is `private` until it earns a real API review.

## License

MIT
