export interface RateLimitOptions {
  perClient: number;
  global: number;
  windowMs: number;
  now?: () => number;
}

export interface RateLimiter {
  allow(clientKey: string): boolean;
}

// Fixed-window counters held in memory only. On serverless hosts each warm
// instance keeps its own counters, so this is a best-effort cap, not a quota.
export function createRateLimiter({
  perClient,
  global,
  windowMs,
  now = Date.now,
}: RateLimitOptions): RateLimiter {
  let windowStart = now();
  let globalCount = 0;
  const clients = new Map<string, number>();

  return {
    allow(clientKey) {
      const current = now();
      if (current - windowStart >= windowMs) {
        windowStart = current;
        globalCount = 0;
        clients.clear();
      }
      const clientCount = clients.get(clientKey) ?? 0;
      if (globalCount >= global || clientCount >= perClient) return false;
      globalCount += 1;
      clients.set(clientKey, clientCount + 1);
      return true;
    },
  };
}
