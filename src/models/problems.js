
const mongoose = require("mongoose");   
const { Schema } = mongoose;

const problemSchema = new Schema({  
    title: {
        type: String,
        required: true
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
    }

}, { timestamps: true }
);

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

        // 4. Remove from any Contests to prevent broken references
        await mongoose.model("contest").updateMany(
            { "problems.problemId": problem._id },
            { $pull: { problems: { problemId: problem._id } } }
        );
    }
});

const Problem = mongoose.model("problem", problemSchema);

module.exports = Problem;