const mongoose = require("mongoose");   
const { Schema } = mongoose;
const invalidateContestCache = require("../utils/contestCache");

const problemSchema = new Schema({  
    title: {
        type: String,
        required: true,
        trim: true
    },  
    problemCode: {
        type: String,
        required: true,
        unique: true,
        uppercase: true,
        trim: true
    },
    description: {
        type: String,
        required: true
    },
    difficulty: {
        type: String,
        enum: ["easy", "medium", "hard"],
        required: true
    },
    tags: {
        type: [String],
        required: true
    },
    category: {
        type: String,
        enum: ["DSA", "SQL", "System Design", "Concurrency", "Math", "Other"],
        default: "DSA"
    },
    companies: { type: [String], default: [] },
    constraints: { type: [String], default: [] },
    timeLimit: { type: Number, default: 2, min: 0.5, max: 30 },
    memoryLimit: { type: Number, default: 256, min: 16, max: 1024 },
    totalSubmissions: { type: Number, default: 0 },
    totalAccepted: { type: Number, default: 0 },
    acceptanceRate: { type: Number, default: 0 },
    visibleTestCases: [
        {
            input: {
                type: String,   
                required: true
            },
            output: {   
                type: String,
                required: true
            },
            explanation: {
                type: String,
                required: true  
            }
        },
        
    ],
    hiddenTestCases: [
        {
            input: {    
                type: String,
                required: true
            },
            output: {
                type: String,
                required: true
            }
        }
    ],

    startCode:[
        {
            language: {
                type: String,
                required: true  
            },
            initialCode: {
                type: String,
                required: true
            }
        }
    ],
    referenceSolution: [
        {
        language: {
            type: String,
            required: true
        },
        completeCode: {
            type: String,
            required: true
        }
    }
    ],

    problemCreator: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    executionLimits: {
        type: Object,
        default: {}
    },

    analytics: {
        type: Object,
        default: {}
    },

    validation: {
        type: Object,
        default: {}
    }

}, { timestamps: true }
);

// --- High-Performance System Design Indexes ---
problemSchema.index({ difficulty: 1, category: 1 });
problemSchema.index({ tags: 1 });
problemSchema.index({ problemCreator: 1 });
problemSchema.index({ totalAccepted: -1 });
problemSchema.index({ createdAt: -1 });

problemSchema.post("findOneAndDelete", async function (problem) {
    if (problem) {
        // 1. Remove this problem from the problemSolved array of all users
        // 2. Deduct the points from users who solved it
        const pointsToDeduct = {
            "easy": 1,
            "medium": 2,
            "hard": 4
        }[problem.difficulty] || 0;

        await mongoose.model("user").updateMany(
            { problemSolved: problem._id },
            { 
                $pull: { problemSolved: problem._id },
                $inc: { totalPoints: -pointsToDeduct }
            }
        );
        
        // 3. Delete all submissions related to this problem
        await mongoose.model("submissions").deleteMany({ problemId: problem._id });

        // Remove the problem from contests and invalidate their cached views.
        const contests = mongoose.model("contest");
        const affectedContests = await contests.find(
            { "problems.problemId": problem._id }
        ).select("_id").lean();

        await contests.updateMany(
            { "problems.problemId": problem._id },
            { $pull: { problems: { problemId: problem._id } } }
        );

        await invalidateContestCache(
            affectedContests.map(contest => contest._id)
        );
    }
});

const Problem = mongoose.model("problem", problemSchema);

module.exports = Problem;