const mongoose = require("mongoose");
const Submission = require("./submission");
const { Schema } = mongoose;


const userSchema = new Schema({

    firstName: {
        type: String,
        required: true,
        minLength: 3,
        maxLength: 50,
    },
    lastName: { 
        type: String,
        minLength: 3,
        maxLength: 50,

    },

    emailId: {
        type: String,
        required: true,
        unique: true,
        trim : true,
        lowercase: true,
        immutable: true,
    },
    age :{
        type: Number,
        min :6,
        max : 80,
    },
    role:{
        type: String,
        enum: ["user", "admin"],
        default: "user",
    },
    problemSolved:{
        type:[{
        type: Schema.Types.ObjectId,
        ref:'problem',
         unique: true,
        }],
       
    },
        // New field for ranking
    totalPoints: {
        type: Number,
        default: 0
    },
    password: {
        type: String,
        required: true

    },
    badges: [{
        badgeId: { type: String, required: true }, 
        unlockedAt: { type: Date, default: Date.now }
    }],
     currentStreak: {
        type: Number,
        default: 0
    },
    longestStreak: {
        type: Number,
        default: 0
    },
    lastSolvedDate: {
        type: Date
    },
    submissionCalendar: {
       type: Map,
       of: Number, // Stores (date: count)
       default: {}
    },
    notifications: [{
        title: String,
        message: String,
        type: { type: String, enum: ['badge', 'streak', 'system'] },
        createdAt: { type: Date, default: Date.now },
        read: { type: Boolean, default: false }
    }],
    contestRating: { type: Number, default: 1200 },
    contestHistory: [{
        contestId: { type: Schema.Types.ObjectId, ref: 'contest' },
        rank: Number,
        oldRating: Number,
        newRating: Number
    }],
    profilePicture: { type: String }
}, {timestamps: true});

// Index for fast leaderboard queries
userSchema.index({ totalPoints: -1 });

//it will call when findbyidanddelete will be use and it will delete all data when deleted account  
userSchema.post("findOneAndDelete", async function (userInfo){
    if(userInfo){
        await mongoose.model('submissions').deleteMany({userId: userInfo._id})
    }
});

const User = mongoose.model("user", userSchema);

module.exports = User;