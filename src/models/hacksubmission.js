const mongoose = require("mongoose");
const { Schema } = mongoose;

const hackathonSubmissionSchema = new Schema({
    hackathonId: {
        type: Schema.Types.ObjectId,
        ref: 'hackathon',
        required: true
    },
    teamId: {
        type: Schema.Types.ObjectId,
        ref: 'team',
        required: true
    },
    projectName: {
        type: String,
        required: true
    },
    projectDescription: String,
    githubLink: {
        type: String,
        required: true
    },
    demoLink: String, // Vercel/Netlify URL
    videoLink: String, // Youtube/Loom
    techStack: [String],
    
    // Judging Section
    scores: [{
        judgeId: { type: Schema.Types.ObjectId, ref: 'user' },
        innovation: { type: Number, min: 1, max: 10 },
        technicalComplexity: { type: Number, min: 1, max: 10 },
        presentation: { type: Number, min: 1, max: 10 },
        feedback: String
    }],
    
    isWinner: {
        type: Boolean,
        default: false
    }
}, { timestamps: true });

// Prevent duplicate submissions from the same team for the same hackathon
hackathonSubmissionSchema.index({ hackathonId: 1, teamId: 1 }, { unique: true });
hackathonSubmissionSchema.index({ hackathonId: 1 });
hackathonSubmissionSchema.index({ teamId: 1 });
hackathonSubmissionSchema.index({ hackathonId: 1, "scores.judgeId": 1 });

const HackathonSubmission = mongoose.model("hackathon_submission", hackathonSubmissionSchema);

module.exports = HackathonSubmission;