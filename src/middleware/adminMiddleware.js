const jwt = require("jsonwebtoken");
const User = require("../models/users");
const redisClient = require("../config/redis");

/**
 * High-Throughput Admin Authorization Middleware
 * 1. Verifies JWT signature and checks role 'admin' directly on JWT payload (Zero-DB Fast-Fail).
 * 2. Checks Redis blocklist before hitting database.
 * 3. Fetches user document excluding sensitive password hash.
 */
const adminMiddleware = async (req, res, next) => {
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

        const { _id, role } = payload;
        if (!_id) {
            return res.status(401).json({ message: "Unauthorized: Malformed token payload" });
        }

        // Fast-fail: Reject non-admin tokens immediately without executing database queries
        if (role !== "admin") {
            return res.status(403).json({ message: "Forbidden: Administrator privilege required" });
        }

        // Check token revocation blocklist in Redis
        if (redisClient && redisClient.isOpen) {
            try {
                const isBlocked = await redisClient.exists(`token:${token}`);
                if (isBlocked) {
                    return res.status(401).json({ message: "Unauthorized: Token has been revoked" });
                }
            } catch (cacheErr) {
                console.warn("[Admin Auth Cache Warning]:", cacheErr.message);
            }
        }

        const user = await User.findById(_id).select("-password");
        if (!user) {
            return res.status(401).json({ message: "Unauthorized: Administrator identity not found" });
        }

        if (user.role !== "admin") {
            return res.status(403).json({ message: "Forbidden: Account is no longer an administrator" });
        }

        req.user = user;
        next();
    } catch (err) {
        console.error("[adminMiddleware Error]:", err.message);
        return res.status(500).json({ message: "Internal Server Error: " + err.message });
    }
};

module.exports = adminMiddleware;
