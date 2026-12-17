const redisClient = require('./src/config/redis');

/**
 * High-Performance Atomic Rate Limiter (Token/Cooldown Bucket)
 * Uses Redis atomic `SET key value EX seconds NX` to eliminate check-then-set race conditions.
 * Implements a fail-open strategy if Redis is temporarily unreachable so users are not blocked.
 */
const submitCodeRateLimiter = async (req, res, next) => {
  const userId = req.user?._id;
  if (!userId) {
    return res.status(401).json({ message: "Please login first" });
  }

  const redisKey = `submit_cooldown:${userId}`;
  const COOLDOWN_SECONDS = 10;

  try {
    if (!redisClient || !redisClient.isOpen) {
      // Fail-open: allow request if Redis is temporarily unavailable
      console.warn("[RateLimiter Warn]: Redis unavailable, failing open for user:", userId);
      return next();
    }

    // Atomic acquisition: sets key ONLY if it does not already exist
    const acquired = await redisClient.set(redisKey, '1', {
      EX: COOLDOWN_SECONDS,
      NX: true
    });

    if (!acquired) {
      // Key already exists; get remaining TTL for precise feedback
      let remaining = COOLDOWN_SECONDS;
      try {
        const ttl = await redisClient.ttl(redisKey);
        if (ttl > 0) remaining = ttl;
      } catch (_) {
        // Fallback to default cooldown
      }

      return res.status(429).json({
        message: `Please wait ${remaining} second${remaining === 1 ? '' : 's'} before submitting again`,
        retryAfter: remaining
      });
    }

    next();
  } catch (error) {
    console.error('[RateLimiter Error]:', error.message);
    // Fail-open to avoid service denial on transient caching errors
    next();
  }
};

module.exports = submitCodeRateLimiter;
