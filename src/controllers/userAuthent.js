const User = require("../models/users");
const validate = require("../utils/validator");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const redisClient = require("../config/redis");
const Submission = require("../models/submission");
const { validateStreak } = require("../utils/streakEngine");

// Helper to invalidate leaderboard cache
const invalidateLeaderboardCache = async () => {
    try {
        if (redisClient && redisClient.isOpen) {
            await redisClient.del("leaderboard:global");
        }
    } catch (err) {
        console.warn("[Leaderboard Invalidation Warning]:", err.message);
    }
};

// register user
const register = async (req, res) => {
    try {
        const { firstName, emailId, password } = req.body;

        validate(req.body);

        const hashedPassword = await bcrypt.hash(password, 10);
        req.body.role = "user";
        req.body.password = hashedPassword;

        const user = await User.create(req.body);

        const reply = {
            firstName: user.firstName,
            emailId: user.emailId,
            _id: user._id,
            role: user.role,
            problemSolved: [],
            totalPoints: 0,
            badges: user.badges,
            currentStreak: user.currentStreak || 0,
            longestStreak: user.longestStreak || 0,
            profilePicture: user.profilePicture,
            notifications: [],
            submissionCalendar: {}
        };

        const token = jwt.sign({ _id: user._id, emailId: user.emailId, role: "user" }, process.env.JWT_SECRET_KEY, { expiresIn: "7 days" });
        res.cookie("token", token, { maxAge: 7 * 24 * 60 * 60 * 1000 });

        // Invalidate leaderboard cache
        await invalidateLeaderboardCache();

        res.status(201).json({
            user: reply,
            message: "user register successfully"
        });
    } catch (err) {
        console.error("Register Error:", err.message);
        if (err.code === 11000) {
            return res.status(400).json({
                message: "This email is already registered. Please try logging in."
            });
        }
        res.status(400).send({ message: err.message || "Internal Server Error" });
    }
};

// login user
const login = async (req, res) => {
    try {
        const { emailId, password } = req.body;

        if (!emailId || !password) {
            return res.status(400).json({ message: "Invalid credentials" });
        }

        const user = await User.findOne({ emailId });
        if (!user) {
            return res.status(400).json({ message: "Invalid credentials" });
        }

        const isPasswordMatch = await bcrypt.compare(password, user.password);
        if (!isPasswordMatch) {
            return res.status(400).json({ message: "Invalid credentials" });
        }

        // --- VALIDATE STREAK ON LOGIN ---
        const streakChanged = validateStreak(user);
        if (streakChanged) {
            await user.save();
        }

        const reply = {
            firstName: user.firstName,
            emailId: user.emailId,
            _id: user._id,
            role: user.role,
            problemSolved: user.problemSolved,
            totalPoints: user.totalPoints,
            badges: user.badges,
            currentStreak: user.currentStreak || 0,
            longestStreak: user.longestStreak || 0,
            profilePicture: user.profilePicture,
            notifications: user.notifications || [],
            submissionCalendar: user.submissionCalendar || {}
        };

        const token = jwt.sign({ _id: user._id, emailId: user.emailId, role: user.role }, process.env.JWT_SECRET_KEY, { expiresIn: "7 days" });
        res.cookie("token", token, { maxAge: 7 * 24 * 60 * 60 * 1000 });
        res.status(200).json({
            user: reply,
            message: "Logged in successfully"
        });
    } catch (err) {
        res.status(500).send({ message: "Internal Server Error" });
    }
};

// logout user
const logout = async (req, res) => {
    try {
        const token = req.cookies?.token;
        if (token) {
            const payload = jwt.decode(token);
            if (redisClient && redisClient.isOpen) {
                await redisClient.set(`token:${token}`, "blocked");
                if (payload?.exp) {
                    await redisClient.expireAt(`token:${token}`, payload.exp);
                }
            }
        }

        res.cookie("token", null, { expires: new Date(Date.now()) });
        res.status(200).send("Logged out successfully");
    } catch (err) {
        res.status(500).send("Internal Server Error: " + err.message);
    }
};

// admin register
const adminRegister = async (req, res) => {
    try {
        const { firstName, emailId, password } = req.body;

        validate(req.body);

        const hashedPassword = await bcrypt.hash(password, 10);
        req.body.password = hashedPassword;

        const user = await User.create(req.body);
        const token = jwt.sign({ _id: user._id, emailId: user.emailId, role: user.role }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
        res.cookie("token", token, { maxAge: 3600000 });
        res.status(201).send("User registered successfully");
    } catch (err) {
        console.error("Register Error:", err.message);
        res.status(400).send({ message: err.message || "Internal Server Error" });
    }
};

// delete account
const deleteProfile = async (req, res) => {
    try {
        const userId = req.user._id;
        await User.findByIdAndDelete(userId);
        await invalidateLeaderboardCache();
        res.status(200).send("Account deleted successfully");
    } catch (err) {
        res.status(400).send({ message: err.message || "Internal Server Error" });
    }
};

// update profile
const updateProfile = async (req, res) => {
    try {
        const userId = req.user._id;
        const updates = req.body;

        const allowedUpdates = [
            "firstName",
            "lastName",
            "profilePicture",
            "about",
            "githubUrl",
            "linkedinUrl"
        ];

        const filteredUpdates = {};
        Object.keys(updates).forEach((key) => {
            if (allowedUpdates.includes(key)) {
                filteredUpdates[key] = updates[key];
            }
        });

        const user = await User.findByIdAndUpdate(
            userId,
            { $set: filteredUpdates },
            { new: true, runValidators: true }
        );

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        await invalidateLeaderboardCache();

        const reply = {
            firstName: user.firstName,
            lastName: user.lastName || "",
            emailId: user.emailId,
            _id: user._id,
            role: user.role,
            problemSolved: user.problemSolved,
            totalPoints: user.totalPoints,
            badges: user.badges,
            currentStreak: user.currentStreak,
            longestStreak: user.longestStreak,
            profilePicture: user.profilePicture,
            notifications: user.notifications || [],
            submissionCalendar: user.submissionCalendar || {}
        };

        res.status(200).json({
            user: reply,
            message: "Profile updated successfully"
        });
    } catch (err) {
        console.error("Update Profile Error:", err.message);
        res.status(400).json({
            message: err.message || "Failed to update profile"
        });
    }
};

// leaderboard (In-Memory Redis Cache-Aside for High-Throughput Access)
const getLeaderboard = async (req, res) => {
    try {
        const cacheKey = "leaderboard:global";

        // 1. Check Redis cache (30s TTL)
        if (redisClient && redisClient.isOpen) {
            try {
                const cached = await redisClient.get(cacheKey);
                if (cached) {
                    return res.status(200).json(JSON.parse(cached));
                }
            } catch (cacheErr) {
                console.warn("[Leaderboard Cache Read Warning]:", cacheErr.message);
            }
        }

        // 2. Query top 50 users from MongoDB
        const leaderboard = await User.find({})
            .select("firstName lastName totalPoints problemSolved _id badges currentStreak longestStreak profilePicture")
            .sort({ totalPoints: -1 })
            .limit(50)
            .lean();

        const formatted = leaderboard.map(u => ({
            _id: u._id,
            firstName: u.firstName,
            lastName: u.lastName || "",
            totalPoints: u.totalPoints || 0,
            badges: u.badges || [],
            currentStreak: u.currentStreak || 0,
            longestStreak: u.longestStreak || 0,
            problemSolved: u.problemSolved ? u.problemSolved.length : 0,
            profilePicture: u.profilePicture
        }));

        // 3. Cache formatted leaderboard in Redis
        if (redisClient && redisClient.isOpen) {
            try {
                await redisClient.set(cacheKey, JSON.stringify(formatted), { EX: 30 });
            } catch (cacheErr) {
                console.warn("[Leaderboard Cache Write Warning]:", cacheErr.message);
            }
        }

        res.status(200).json(formatted);
    } catch (err) {
        res.status(500).send(err.message);
    }
};

// GET /user/search?q=query
const searchUsers = async (req, res) => {
    try {
        const { q } = req.query;
        if (!q || typeof q !== "string" || q.trim().length === 0) return res.json([]);

        // Sanitize input to prevent ReDoS (Regular Expression Denial of Service)
        const sanitized = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

        const users = await User.find({
            $or: [
                { firstName: { $regex: sanitized, $options: 'i' } },
                { lastName: { $regex: sanitized, $options: 'i' } },
                { emailId: { $regex: sanitized, $options: 'i' } }
            ]
        })
        .select('firstName lastName emailId profilePicture avatar')
        .limit(10)
        .lean();

        res.json(users);
    } catch (err) {
        res.status(500).send("Search Error: " + err.message);
    }
};

// Check active session & validate streak
const checkUser = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: "User not found" });

        const streakChanged = validateStreak(user);
        if (streakChanged) {
            await user.save();
        }

        const reply = {
            firstName: user.firstName,
            lastName: user.lastName || "",
            emailId: user.emailId,
            _id: user._id,
            role: user.role,
            problemSolved: user.problemSolved,
            totalPoints: user.totalPoints,
            badges: user.badges,
            currentStreak: user.currentStreak,
            longestStreak: user.longestStreak,
            profilePicture: user.profilePicture,
            notifications: user.notifications || [],
            submissionCalendar: user.submissionCalendar || {}
        };
        res.status(200).json({ user: reply, message: "valid user" });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

const markNotificationsRead = async (req, res) => {
    try {
        await User.updateOne(
            { _id: req.user._id },
            { $set: { "notifications.$[].read": true } }
        );
        res.status(200).json({ message: "Notifications marked as read" });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

const deleteNotification = async (req, res) => {
    try {
        const { id } = req.params;
        await User.updateOne(
            { _id: req.user._id },
            { $pull: { notifications: { _id: id } } }
        );
        res.status(200).json({ message: "Notification removed successfully" });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

module.exports = {
    register,
    login,
    logout,
    adminRegister,
    deleteProfile,
    searchUsers,
    getLeaderboard,
    checkUser,
    markNotificationsRead,
    deleteNotification,
    updateProfile
};
