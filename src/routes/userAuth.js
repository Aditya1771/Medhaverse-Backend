const express = require("express");
const { register, login, logout,adminRegister,deleteProfile,getLeaderboard, markNotificationsRead ,searchUsers,updateProfile} = require("../controllers/userAuthent");  
const userMiddleware = require("../middleware/userMiddleware"); 
const adminMiddleware = require("../middleware/adminMiddleware");


const authRouter = express.Router();

// Register
authRouter.post("/register", register);


// Login
authRouter.post("/login", login);

// Logout
authRouter.post("/logout",userMiddleware, logout);

// admin register

authRouter.post("/admin/register", adminMiddleware, adminRegister);

// get profile
// authRouter.get("/profile", getProfile);

authRouter.patch("/profile/update", userMiddleware, updateProfile);

authRouter.post("/profile",userMiddleware,deleteProfile)

authRouter.get("/leaderboard", getLeaderboard);

// --- NEW ROUTE TO CLEAR NOTIFICATIONS ---
authRouter.post("/mark-read", userMiddleware, markNotificationsRead);

authRouter.get("/search", adminMiddleware, searchUsers);

//check auth if user is already have an account
authRouter.get("/check",userMiddleware,(req,res)=>{
    const user = req.user;
    const reply= {
            firstName : user.firstName,
            emailId : user.emailId,
            _id: user._id,
            role : user.role,
            problemSolved : user.problemSolved.length,
            // --- UPDATED FOR POP-UPS & PROFILE ---
            totalPoints: user.totalPoints || 0,
            badges: user.badges || [],
            currentStreak: user.currentStreak || 0,
            longestStreak: user.longestStreak || 0,
            profilePicture: user.profilePicture,
            notifications: user.notifications || [],
            submissionCalendar: user.submissionCalendar || {}
        }

        res.status(201).json(
            {
                user : reply,
                message : "valid user"
            }
        ); 
})

module.exports = authRouter;