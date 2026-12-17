const jwt = require("jsonwebtoken");
const User = require("../models/users");
const redisClient = require("../config/redis");

/**
 * High-Throughput User Authentication Middleware
 * 1. Verifies JWT signature and payload.
 * 2. Checks Redis blocklist BEFORE hitting the database (Fast Fail-Path).
 * 3. Fetches user document excluding sensitive password hash.
 */
const userMiddleware = async (req, res, next) => {
    try {
        const token = req.cookies?.token;
        if (!token) {
            return res.status(401).json({ message: "Unauthorized: Missing authentication token" });
        }

        let payload;
        try {
            payload = jwt.verify(token, process.env.JWT_SECRET_KEY);
        } catch (jwtErr) {
            return res.status(401).json({ message: "Unauthorized: Token expired or invalid" });
        }

        const { _id } = payload;
        if (!_id) {
            return res.status(401).json({ message: "Unauthorized: Malformed token payload" });
        }

        // Fast-path: Check token revocation blocklist in Redis before hitting MongoDB
        if (redisClient && redisClient.isOpen) {
            try {
                const isBlocked = await redisClient.exists(`token:${token}`);
                if (isBlocked) {
                    return res.status(401).json({ message: "Unauthorized: Token has been revoked" });
                }
            } catch (cacheErr) {
                console.warn("[Auth Cache Warning]: Unable to verify blocklist:", cacheErr.message);
            }
        }

        // Query user excluding sensitive credentials
        const user = await User.findById(_id).select("-password");
        if (!user) {
            return res.status(401).json({ message: "Unauthorized: User identity not found" });
        }

        req.user = user;
        next();
    } catch (err) {
        console.error("[userMiddleware Error]:", err.message);
        return res.status(500).json({ message: "Internal Server Error: " + err.message });
    }
};

module.exports = userMiddleware;
