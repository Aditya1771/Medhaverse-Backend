const mongoose = require("mongoose");
const { Schema } = mongoose;

const contestSchema = new Schema({
    
    title: {
        type: String,
        required: [true, "Title is required"],
        trim: true,
        minLength: 3,
        maxLength: 100
    },
    description: {
        type: String,
        required: [true, "Description is required"],
    },
    startTime: {
        type: Date,
        required: [true, "Start time is required"],
    },
    endTime: {
        type: Date,
        required: [true, "End time is required"],
    },
    problems: [{
        problemId: {
            type: Schema.Types.ObjectId,
            ref: 'problem', 
            required: true
        },
        points: {
            type: Number,
            required: true,
            default: 100
        }
    }],
    contestCreator: {
        type: Schema.Types.ObjectId,
        ref: 'user',
        required: true
    },
    participants: [{
        type: Schema.Types.ObjectId,    
        ref: 'user'
    }],
    isPrivate: {
        type: Boolean,
        default: false
    },
    password: {
        type: String,
        // select: false so password isn't leaked in GET requests
        select: false, 
        required: function() { return this.isPrivate; }
    },
   
}, { 
    timestamps: true,
    //  Without this, your 'status' virtual won't show up in React/Postman
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Calculate status of contest based on current time
contestSchema.virtual("status").get(function() {
    const now = new Date();
    if (now < this.startTime) return 'upcoming';
    if (now > this.endTime) return 'ended';
    return 'live';
});

// Combined Validation Middleware

contestSchema.pre("save", async function () {
    if (this.isPrivate && !this.password) {
        throw new Error("Password is required for private contests");
    }
    if (this.endTime <= this.startTime) {
        throw new Error("End time must be after start time");
    }
    // With async, you don't call next(). Mongoose waits for the function to finish.
});

// Cascade delete: When a contest is deleted
contestSchema.post("findOneAndDelete", async function(contest) {
    if (contest) {
        // 1. Remove all submissions related to this contest
        // Ensure the model name matches exactly what you exported ('submissions')
        await mongoose.model("submissions").deleteMany({ contestId: contest._id });
        
        // 2. Update all users: Remove contest from their history
        await mongoose.model("user").updateMany(
            { _id: { $in: contest.participants } },
            { $pull: { contestHistory: { contestId: contest._id } } }
        );
    }
});

// Indexes
contestSchema.index({ startTime: 1, endTime: 1 });
contestSchema.index({ "problems.problemId": 1 });

const Contest = mongoose.model("contest", contestSchema);
module.exports = Contest;