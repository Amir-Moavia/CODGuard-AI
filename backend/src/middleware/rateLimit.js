import { AppError } from './errorHandler.js';

/**
 * Lightweight in-memory fixed-window rate limiter for authentication endpoints.
 * Periodically purges expired entries to prevent unbounded memory growth.
 */
export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, skipInTest = true } = {}) {
  const hits = new Map();

  function pruneExpired(now = Date.now()) {
    for (const [key, record] of hits.entries()) {
      if (now >= record.resetAt) {
        hits.delete(key);
      }
    }
  }

  const cleanupTimer = setInterval(() => pruneExpired(), windowMs);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  const middleware = (req, _res, next) => {
    if (skipInTest && process.env.NODE_ENV === 'test') {
      return next();
    }

    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = hits.get(key);

    if (!record || now > record.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    record.count += 1;
    if (record.count > max) {
      return next(new AppError('Too many authentication attempts. Please try again later.', 429, 'RATE_LIMITED'));
    }

    return next();
  };

  middleware._hits = hits;
  middleware._pruneExpired = pruneExpired;
  return middleware;
}
