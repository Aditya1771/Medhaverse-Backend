const express = require("express");
const { 
    register, 
    login, 
    logout, 
    adminRegister, 
    deleteProfile, 
    getLeaderboard, 
    markNotificationsRead, 
    deleteNotification,
    searchUsers, 
    updateProfile,
    checkUser
} = require("../controllers/userAuthent");  
const userMiddleware = require("../middleware/userMiddleware"); 
const adminMiddleware = require("../middleware/adminMiddleware");

const authRouter = express.Router();

// Register
authRouter.post("/register", register);

// Login
authRouter.post("/login", login);

// Logout
authRouter.post("/logout", userMiddleware, logout);

// Admin register
authRouter.post("/admin/register", adminMiddleware, adminRegister);

// Profile updates & account deletion
authRouter.patch("/profile/update", userMiddleware, updateProfile);
authRouter.post("/profile", userMiddleware, deleteProfile);

// Leaderboard
authRouter.get("/leaderboard", getLeaderboard);

// Clear notifications
authRouter.post("/mark-read", userMiddleware, markNotificationsRead);
authRouter.delete("/notification/:id", userMiddleware, deleteNotification);

// Search users (Admin only)
authRouter.get("/search", adminMiddleware, searchUsers);

// Check active session & validate streak
authRouter.get("/check", userMiddleware, checkUser);

module.exports = authRouter;
