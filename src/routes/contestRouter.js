const express = require("express");
const contestRouter = express.Router();
const adminMiddleware = require("../middleware/adminMiddleware");
const userMiddleware = require("../middleware/userMiddleware");

const {
    createContest,
    updateContest,
    deleteContest,
    getAllContests,
    getContestById,
    addProblemToContest,
    removeProblemFromContest,
    registerForContest,
    getRegisteredContests,
    getContestLeaderboard,
    getMyContestSubmissions,
    getContestStats,
    getServerTime
} = require("../controllers/contestController");

// --- ADMIN ROUTES ---
// Create a new contest
contestRouter.post("/createContest", adminMiddleware, createContest);

// Update contest details (title, time, etc.)
contestRouter.patch("/update/:id", adminMiddleware, updateContest);

// Delete a contest
contestRouter.delete("/delete/:id", adminMiddleware, deleteContest);

// Add an existing problem to a contest
contestRouter.patch("/add-problem/:id", adminMiddleware, addProblemToContest);

// Remove a problem from a contest
contestRouter.patch("/remove-problem/:id", adminMiddleware, removeProblemFromContest);


// --- PUBLIC / REAL-TIME ROUTES ---
// Server time synchronization endpoint (no auth needed for clock sync)
contestRouter.get("/server-time", getServerTime);


// --- USER AUTHENTICATED ROUTES ---
// Fetch all contests (for the listing page)
contestRouter.get("/getAllContests", userMiddleware, getAllContests);

// Fetch specific contest details (and its problems)
contestRouter.get("/getContestById/:id", userMiddleware, getContestById);

// Register a user for a contest
contestRouter.post("/register/:id", userMiddleware, registerForContest);

// Get list of contests the logged-in user is participating in
contestRouter.get("/myContests", userMiddleware, getRegisteredContests);

// Get the leaderboard for a specific contest
contestRouter.get("/leaderboard/:id", userMiddleware, getContestLeaderboard);

// Get only the submissions I made during this contest
contestRouter.get("/my-submissions/:id", userMiddleware, getMyContestSubmissions);

// High-level contest statistics (participants, solve rates)
contestRouter.get("/stats/:id", userMiddleware, getContestStats);

module.exports = contestRouter;
