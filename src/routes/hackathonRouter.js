const express = require("express");
const hackathonRouter = express.Router();
const adminMiddleware = require("../middleware/adminMiddleware");
const userMiddleware = require("../middleware/userMiddleware");

const {
    // Admin/Organizer Controllers
    createHackathon,
    updateHackathon,
    deleteHackathon,
    addJudgeToHackathon,
    
    // Public/User Controllers
    getAllHackathons,
    getHackathonById,
    registerForHackathon,
    
    // Team Management Controllers
    createTeam,
    joinTeam,
    leaveTeam,
    getTeamDetails,
    getMyTeam,
    
    // Submission Controllers
    submitProject,
    getMySubmission,
    
    // Judging Controllers
    scoreSubmission,
    getHackathonLeaderboard
} = require("../controllers/hackathonController");

// --- ADMIN / ORGANIZER ROUTES ---
// Create a new hackathon
hackathonRouter.post("/create", adminMiddleware, createHackathon);

// Update hackathon details (dates, tracks, description)
hackathonRouter.patch("/update/:id", adminMiddleware, updateHackathon);

// Delete a hackathon
hackathonRouter.delete("/delete/:id", adminMiddleware, deleteHackathon);

// Assign a judge to the hackathon
hackathonRouter.patch("/add-judge/:id", adminMiddleware, addJudgeToHackathon);


// --- PUBLIC / GENERAL USER ROUTES ---
// Fetch all hackathons (listing page)
hackathonRouter.get("/all", userMiddleware, getAllHackathons);

// Get specific hackathon details (including tracks and rules)
hackathonRouter.get("/get/:id", userMiddleware, getHackathonById);

// Initial registration for a hackathon
hackathonRouter.post("/register/:id", userMiddleware, registerForHackathon);


// --- TEAM MANAGEMENT ROUTES ---
// Create a team for a specific hackathon
hackathonRouter.post("/team/create/:hackathonId", userMiddleware, createTeam);
// Join an existing team using an invite code
hackathonRouter.post("/team/join", userMiddleware, joinTeam);



// Get details of a team (members, etc.)
hackathonRouter.get("/team/:teamId", userMiddleware, getTeamDetails);
// *********************************************************************************************
// Leave a team
hackathonRouter.post("/team/leave/:teamId", userMiddleware, leaveTeam);

//get team
 hackathonRouter.get("/team/my-team/:hackathonId", userMiddleware, getMyTeam);
// --- SUBMISSION ROUTES ---
// Submit project (GitHub link, demo link, etc.) - Usually restricted to Team Leader
hackathonRouter.post("/submit/:hackathonId", userMiddleware, submitProject);

// View the current team's submission
hackathonRouter.get("/my-submission/:hackathonId", userMiddleware, getMySubmission);


// --- JUDGING & RESULTS ROUTES ---
// Judge a submission (Innovation, Complexity, UI scores)
// Usually needs a judgeMiddleware, but can use adminMiddleware or custom logic
hackathonRouter.post("/score/:submissionId", adminMiddleware, scoreSubmission);

// Get the final rankings/leaderboard
hackathonRouter.get("/leaderboard/:hackathonId", userMiddleware, getHackathonLeaderboard);

module.exports = hackathonRouter;