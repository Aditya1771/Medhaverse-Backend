const redisClient = require("../config/redis");

const invalidateHackathonCache = async (
    hackathonIds = [],
    { includeLists = true } = {}
) => {
    try {
        if (!redisClient || !redisClient.isOpen) return;

        const ids = (Array.isArray(hackathonIds) ? hackathonIds : [hackathonIds])
            .filter(Boolean)
            .map(id => id.toString());

        const keys = includeLists ? ["hackathon:all"] : [];

        ids.forEach(id => {
            keys.push(
                `hackathon:${id}`,
                `hackathon:leaderboard:${id}`,
                `hackathon:stats:${id}`
            );
        });

        const deleteKeys = async (keysToDelete) => {
            const uniqueKeys = [...new Set(keysToDelete)];
            if (uniqueKeys.length === 0) return;

            const results = await Promise.allSettled(
                uniqueKeys.map(key => redisClient.del(key))
            );

            results.forEach(result => {
                if (result.status === "rejected") {
                    console.warn(
                        "[Redis Hackathon Cache Invalidation Warning]:",
                        result.reason?.message || result.reason
                    );
                }
            });
        };

        await deleteKeys(keys);

        if (includeLists) {
            const listKeys = [];

            for await (const key of redisClient.scanIterator({
                MATCH: "hackathon:all:*",
                COUNT: 100
            })) {
                listKeys.push(key);
            }

            await deleteKeys(listKeys);
        }
    } catch (err) {
        console.warn(
            "[Redis Hackathon Cache Invalidation Error]:",
            err.message
        );
    }
};

module.exports = invalidateHackathonCache;
