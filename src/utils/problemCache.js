const redisClient = require('../config/redis');

/**
 * Non-blocking Redis Cache Invalidation Engine for Problems
 * Employs SCAN iterator to delete keys in batches without freezing Redis single thread.
 */
const invalidateProblemCache = async (problemId) => {
    if (!redisClient || !redisClient.isOpen) return;

    try {
        const keysToDelete = [];

        if (problemId) {
            keysToDelete.push(`problem:${problemId}`);
            keysToDelete.push(`problem:stats:${problemId}`);
        }

        // Non-blocking scan for all problem list and catalog permutations
        for await (const key of redisClient.scanIterator({
            MATCH: 'problem:all:*',
            COUNT: 100
        })) {
            keysToDelete.push(key);
        }

        // Invalidate daily challenge caches when problem catalog changes
        for await (const key of redisClient.scanIterator({
            MATCH: 'dailyChallenge:*',
            COUNT: 100
        })) {
            keysToDelete.push(key);
        }

        if (keysToDelete.length > 0) {
            await redisClient.del(keysToDelete);
        }
    } catch (err) {
        console.warn('[Problem Cache Invalidation Warning]:', err.message);
    }
};

module.exports = invalidateProblemCache;
