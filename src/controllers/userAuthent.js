const User = require("../models/users");
const validate = require("../utils/validator");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const redisClient = require("../config/redis");
const Submission = require("../models/submission");
// --- NEW IMPORT FOR STREAK VALIDATION ---
const { validateStreak } = require("../utils/streakEngine");

// register user
const register = async(req, res) => {
   try{
    const { firstName,emailId, password } = req.body;

    // validate krenge 
    validate(req.body);

    // check email exist to nhi krta ye apne aap check ho jaega

    // hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // in this route fix everyone as user role because this is user registration route
    req.body.role = "user";

    // update password in req.body
    req.body.password = hashedPassword;

   
    // create user in db
    const user =await User.create(req.body);
     // token generate krna hai
     const reply= {
        firstName: user.firstName,
        emailId: user.emailId,
        _id: user._id,
        role:user.role,
        problemSolved : [], // Changed to empty array for consistency
        totalPoints : 0,
        badges: user.badges,
        currentStreak: user.currentStreak || 0, // Added streak
        longestStreak: user.longestStreak || 0, // Added streak
        profilePicture: user.profilePicture, // Added for immediate navbar update
        notifications: [], // Added for smart navbar
        submissionCalendar: {} // Added for heatmap
    }
    const token = jwt.sign({_id: user._id,emailId: user.emailId, role: "user" }, process.env.JWT_SECRET_KEY, { expiresIn: "7 days" });
    // set token in cookie
    res.cookie("token", token, { maxAge: 7 * 24 * 60 * 60 * 1000 });
    res.status(201).json(
            {
                user : reply,
                message : "user register successfully"
            }
        ); 

   }
    catch(err){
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

const login = async(req, res) => {
    try{
        const { emailId, password } = req.body;

        if(!emailId){  
            return res.status(400).json({ message: "Invalid credentials" });
        }
        if(!password){
            return res.status(400).json({ message: "Invalid credentials" });
        }

        const user = await User.findOne({ emailId });
        if(!user){
            return res.status(400).json({ message: "Invalid credentials" });
        }
        const isPasswordMatch = await bcrypt.compare(password, user.password);
        if(!isPasswordMatch){
            return res.status(400).json({ message: "Invalid credentials" });
        }

        // --- VALIDATE STREAK ON LOGIN ---
        validateStreak(user);
        await user.save();

        const reply= {
           firstName: user.firstName,
        emailId: user.emailId,
        _id: user._id,
        role:user.role,
        problemSolved : user.problemSolved, // Returning the array
        totalPoints : user.totalPoints,
        badges: user.badges,
        currentStreak: user.currentStreak || 0, // Added streak
        longestStreak: user.longestStreak || 0, // Added streak
        profilePicture: user.profilePicture, // Added for immediate navbar update
        notifications: user.notifications || [], // Added for navbar notifications
        submissionCalendar: user.submissionCalendar || {} // Added for profile heatmap
        }
        // token generate krna hai
        const token = jwt.sign({_id: user._id,emailId: user.emailId ,role: user.role}, process.env.JWT_SECRET_KEY, { expiresIn: "7 days" });
        // set token in cookie
        // Fixed: maxAge changed to 7 days to match JWT expiresIn
        res.cookie("token", token, { maxAge: 7 * 24 * 60 * 60 * 1000 }); 
        res.status(200).json(
            {
                user : reply,
                message : "Logged in successfully"
            }
        );


    }
    catch(err){
        res.status(500).send({ message: "Internal Server Error" });
    }
}

// logout user

const logout = async (req, res) => {
    try{
        // validate token (middleware me kr denge)

        const token = req.cookies.token;
        const payload = jwt.decode(token);  

        await redisClient.set(`token:${token}`, "blocked");
        await redisClient.expireAt(`token:${token}`,payload.exp); // token ko 1 hour ke liye block kr denge
        // redis me token add kr denge taki wo token invalid ho jaega
        // cookie clear kr denge

        res.cookie("token",null,{expires: new Date(Date.now())}); // cookie clear kr denge
        res.status(200).send("Logged out successfully");

    }
    catch(err){
        res.status(500).send( "Internal Server Error" + err.message);
    }
}

// admin register

const adminRegister = async(req, res) => {
    try{
    const { firstName,emailId, password } = req.body;

    // if(req.user.role !== "admin"){
    //     return res.status(403).json({ message: "Forbidden: Only admins can register new admins" });
    // }

    // validate krenge 
    validate(req.body);

    // check email exist to nhi krta ye aapne aap check ho jaega

    // hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // in this route fix everyone as admin role because this is admin registration route
    // req.body.role = "admin";

    // update password in req.body
    req.body.password = hashedPassword;

   
    // create user in db
    const user =await User.create(req.body);
     // token generate krna hai
    const token = jwt.sign({_id: user._id,emailId: user.emailId, role: user.role }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
    // set token in cookie
    res.cookie("token", token, { maxAge: 3600000 });
    res.status(201).send("User registered successfully");


   }
    catch(err){
        console.error("Register Error:", err.message);
        res.status(400).send({ message: err.message || "Internal Server Error" });
    }


}


// delete account

const deleteProfile = async(req,res)=>{
    try{
        const userId = req.user._id;
        // userSchema se delete
        await User.findByIdAndDelete(userId);

        //submission se v delete krna hai...
        // await Submission.deleteMany({userId});

        res.status(200).send("Account deleted successfully");

    }
    catch(err){
      res.status(400).send({ message: err.message || "Internal Server Error" });
     }
}

// update profile
const updateProfile = async (req, res) => {
    try {
        const userId = req.user._id; 
        const updates = req.body; 
        
        // DEBUG: Check your terminal to see if data is actually arriving
        console.log("Incoming Updates:", updates);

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
                // Only add to update object if the value actually exists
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

        // Return the SAME structure as checkUser so Redux stays happy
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

//leaderboard
const getLeaderboard = async (req, res) => {
    try {
        const leaderboard = await User.find({})
            // !! MUST INCLUDE problemSolved, badges and currentStreak !!
            .select("firstName lastName totalPoints problemSolved _id badges currentStreak longestStreak profilePicture") 
            .sort({ totalPoints: -1 }) 
            .limit(50)
            .lean();

        const formatted = leaderboard.map(u => ({
            _id: u._id,
            firstName: u.firstName,
            lastName: u.lastName || "",
            totalPoints: u.totalPoints || 0,
            // Convert array to count here for efficiency
            badges: u.badges || [],
            currentStreak: u.currentStreak || 0, // Added streak for leaderboard
            longestStreak: u.longestStreak || 0, // Added longest streak for leaderboard
            problemSolved: u.problemSolved ? u.problemSolved.length : 0, 
            profilePicture: u.profilePicture
        }));

        res.status(200).json(formatted);
    } catch (err) {
        res.status(500).send(err.message);
    }

};

// GET /user/search?q=query
// --- In your User Controller ---
const searchUsers = async (req, res) => {
    try {
        const { q } = req.query;
        if (!q) return res.json([]);

        // Search in firstName, lastName, AND emailId
        const users = await User.find({
            $or: [
                { firstName: { $regex: q, $options: 'i' } },
                { lastName: { $regex: q, $options: 'i' } },
                { emailId: { $regex: q, $options: 'i' } } // Ensure this field name matches your DB
            ]
        })
        .select('firstName lastName emailId avatar') // Only send necessary data
        .limit(10);

        res.json(users);
    } catch (err) {
        res.status(500).send("Search Error: " + err.message);
    }
};
// --- NEW FUNCTIONS FOR SMART PROFILE & NAVBAR ---

const checkUser = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if(!user) return res.status(404).json({message: "User not found"});

        validateStreak(user);
        await user.save();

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
        res.status(200).json({ user: reply });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

const markNotificationsRead = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        user.notifications.forEach(n => n.read = true);
        await user.save();
        res.status(200).json({ message: "Notifications marked as read" });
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
    updateProfile
};