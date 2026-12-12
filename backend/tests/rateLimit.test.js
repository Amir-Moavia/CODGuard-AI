import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRateLimiter } from '../src/middleware/rateLimit.js';

describe('Rate Limiter Middleware', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('blocks requests exceeding max within window and cleans up expired entries', () => {
    vi.useFakeTimers();
    const limiter = createRateLimiter({ windowMs: 1000, max: 2, skipInTest: false });
    const req = { ip: '192.168.1.10' };

    const next1 = vi.fn();
    limiter(req, {}, next1);
    expect(next1).toHaveBeenCalledWith();

    const next2 = vi.fn();
    limiter(req, {}, next2);
    expect(next2).toHaveBeenCalledWith();

    const next3 = vi.fn();
    limiter(req, {}, next3);
    expect(next3.mock.calls[0][0]?.statusCode).toBe(429);
    expect(limiter._hits.size).toBe(1);

    // Advance past windowMs so periodic cleanup purges expired entry
    vi.advanceTimersByTime(1500);
    expect(limiter._hits.size).toBe(0);
  });
});
