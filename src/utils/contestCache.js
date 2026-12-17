const redisClient = require("../config/redis");

const invalidateContestCache = async (
    contestIds = [],
    { includeLists = true } = {}
) => {
    try {
        if (!redisClient || !redisClient.isOpen) return;

        const ids = (Array.isArray(contestIds) ? contestIds : [contestIds])
            .filter(Boolean)
            .map(id => id.toString());

        const keys = includeLists ? ["contest:all"] : [];

        ids.forEach(id => {
            keys.push(
                `contest:${id}`,
                `contest:leaderboard:${id}`,
                `contest:stats:${id}`
            );
        });

        const deleteKeys = async keysToDelete => {
            const results = await Promise.allSettled(
                [...new Set(keysToDelete)].map(key => redisClient.del(key))
            );

            results.forEach(result => {
                if (result.status === "rejected") {
                    console.warn(
                        "[Redis Cache Invalidation Error]:",
                        result.reason?.message || result.reason
                    );
                }
            });
        };

        await deleteKeys(keys);

        if (includeLists) {
            const listKeys = [];

            for await (const key of redisClient.scanIterator({
                MATCH: "contest:all:*",
                COUNT: 100
            })) {
                listKeys.push(key);
            }

            await deleteKeys(listKeys);
        }
    } catch (err) {
        console.warn(
            "[Redis Cache Invalidation Error]:",
            err.message
        );
    }
};

module.exports = invalidateContestCache;
