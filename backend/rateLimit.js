// ============================================================
// QuickBite — Minimal in-memory rate limiter
// Good enough for a single instance; swap for Redis-backed
// limiting if the API is ever scaled horizontally.
// ============================================================

function rateLimit({ windowMs, max, keyBy = req => req.ip }) {
  const hits = new Map(); // key -> { count, resetAt }

  // Periodically drop expired buckets so memory stays bounded
  const sweeper = setInterval(() => {
    const now = Date.now();
    hits.forEach((v, k) => { if (v.resetAt <= now) hits.delete(k); });
  }, windowMs);
  sweeper.unref();

  return (req, res, next) => {
    const key = keyBy(req);
    const now = Date.now();
    let bucket = hits.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      hits.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        error: `Too many attempts. Please try again in ${Math.ceil(retryAfter / 60)} minute(s).`,
      });
    }
    next();
  };
}

module.exports = { rateLimit };
