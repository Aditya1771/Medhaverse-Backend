const cookieParser = require("cookie-parser");
const express = require("express");
const compression = require("compression");
const mongoose = require("mongoose");
const cors = require('cors');
require("dotenv").config();

const main = require("./config/db");
const redisClient = require("./config/redis");
const User = require("./models/users");
const authRouter = require("./routes/userAuth");
const problemRouter = require("./routes/problemCreator");
const submitRouter = require("./routes/submit");
const contestRouter = require("./routes/contestRouter");
const hackathonRouter = require("./routes/hackathonRouter");
const aiRouter = require("./routes/aiChattingRouter");

const app = express();

// High-Throughput Network Optimizations: Gzip/Brotli Payload Compression
app.use(compression({
    level: 6,
    threshold: 1024, // Only compress responses larger than 1KB
    filter: (req, res) => {
        if (req.headers['x-no-compression']) return false;
        return compression.filter(req, res);
    }
}));

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));
app.use(cookieParser());

app.use(cors({
    origin: 'http://localhost:5173',
    credentials: true
}));

// --- SYSTEM DESIGN HEALTH MONITORING ENDPOINT ---
app.get("/health", (req, res) => {
    const mongoConnected = mongoose.connection.readyState === 1;
    const redisConnected = redisClient && redisClient.isOpen;
    const isHealthy = mongoConnected;

    res.status(isHealthy ? 200 : 503).json({
        status: isHealthy ? "HEALTHY" : "DEGRADED",
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        services: {
            database: mongoConnected ? "connected" : "disconnected",
            redis: redisConnected ? "connected" : "disconnected"
        },
        memoryUsage: {
            heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
            rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024)
        }
    });
});

// Application Routes
app.use("/user", authRouter);
app.use("/problem", problemRouter);
app.use("/submission", submitRouter);
app.use("/contest", contestRouter);
app.use("/hackathon", hackathonRouter);
app.use("/ai", aiRouter);

// --- CENTRALIZED GLOBAL ERROR HANDLER ---
app.use((err, req, res, next) => {
    console.error("[Global Error Handler]:", err);
    const statusCode = err.status || err.statusCode || 500;
    res.status(statusCode).json({
        success: false,
        message: err.message || "Internal Server Error",
        ...(process.env.NODE_ENV === "development" ? { stack: err.stack } : {})
    });
});

// Server Lifecycle & Graceful Shutdown
let server;

const InitializeConnection = async () => {
    try {
        await Promise.all([main(), redisClient.connect()]);
        console.log("Connected to MongoDB connection pool and Redis cache successfully!");

        // Drop legacy unique index on users.problemSolved if it exists from older schema versions
        User.collection.dropIndex("problemSolved_1").catch(() => {});

        const port = process.env.PORT || 5000;
        server = app.listen(port, () => {
            console.log(`Server is running on port: ${port}`);
        });
    } catch (err) {
        console.error("Failed to connect to database/cache:", err);
        process.exit(1);
    }
};

const gracefulShutdown = async (signal) => {
    console.log(`[System Lifecycle]: ${signal} received. Initiating graceful shutdown...`);
    if (server) {
        server.close(async () => {
            console.log("[System Lifecycle]: HTTP connection server closed.");
            try {
                await mongoose.connection.close(false);
                console.log("[MongoDB]: Connection pool closed gracefully.");

                if (redisClient && redisClient.isOpen) {
                    await redisClient.quit();
                    console.log("[Redis]: Cache client disconnected gracefully.");
                }

                process.exit(0);
            } catch (cleanupErr) {
                console.error("[System Lifecycle Error]: Cleanup failed:", cleanupErr);
                process.exit(1);
            }
        });

        // Force shutdown after 10s if connections fail to drain
        setTimeout(() => {
            console.error("[System Lifecycle Error]: Forced termination due to timeout.");
            process.exit(1);
        }, 10000).unref();
    } else {
        process.exit(0);
    }
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

InitializeConnection();
