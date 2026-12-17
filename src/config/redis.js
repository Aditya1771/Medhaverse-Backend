const redis = require('redis');
const { createClient } = redis;

const redisClient = createClient({
    username: 'default',
    password: process.env.REDIS_PASS,
    socket: {
        host: process.env.REDIS_HOST,
        port: process.env.REDIS_PORT,
        reconnectStrategy: (retries) => {
            if (retries > 10) {
                console.error('[Redis Error]: Max reconnect retries reached.');
                return new Error('Max Redis reconnection retries reached');
            }
            // Exponential backoff with maximum 3 second delay
            return Math.min(retries * 200, 3000);
        }
    }
});

redisClient.on('error', (err) => {
    console.warn('[Redis Client Warning]:', err.message);
});

redisClient.on('reconnecting', () => {
    console.log('[Redis] Reconnecting to in-memory instance...');
});

redisClient.on('ready', () => {
    console.log('[Redis] Connection ready for high-throughput caching');
});

module.exports = redisClient;
