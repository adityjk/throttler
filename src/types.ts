export type Decision = {
  allowed: boolean;
  /** Requests left in the current window, after counting this one. */
  remaining: number;
  /** Milliseconds since epoch when the oldest hit leaves the window. */
  resetAt: number;
  limit: number;
};

export type Store = {
  hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<Decision>;
  reset(key: string): Promise<void>;
};

export type LimiterOptions = {
  limit: number;
  windowMs: number;
  /** Injectable clock; inject it in tests so a window is not a 60 second wait. */
  now?: () => number;
};

export type Limiter = {
  check(key: string): Promise<Decision>;
  reset(key: string): Promise<void>;
};
