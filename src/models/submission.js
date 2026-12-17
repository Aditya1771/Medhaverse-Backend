
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const caseResultSchema = new Schema({
    index: {
        type: Number,
        min: 0
    },
    status: {
        type: String,
        maxlength: 100
    },
    statusId: Number,
    passed: Boolean,
    runtime: {
        type: Number,
        min: 0,
        default: 0
    },
    memory: {
        type: Number,
        min: 0,
        default: 0
    },
    stderr: {
        type: String,
        maxlength: 5000
    },
    stdout: {
        type: String,
        maxlength: 5000
    }
}, { _id: false });


const submissionSchema = new Schema({

    userId: {
        type: Schema.Types.ObjectId,
        ref: "user",
        required: true
    },

    problemId: {
        type: Schema.Types.ObjectId,
        ref: "problem",
        required: true
    },

    code: {
        type: String,
        required: true
    },

    language: {
        type: String,
        required: true,
        enum: ["javascript", "c++", "java"]
    },

    status: {
        type: String,
        enum: [
            "pending",
            "accepted",
            "wrong",
            "error",
            "time limit exceeded",
            "memory limit exceeded"
        ],
        default: "pending"
    },

    runtime: {
        type: Number,
        default: 0,
        min: 0
    },

    memory: {
        type: Number,
        default: 0,
        min: 0
    },

    contestId: {
        type: Schema.Types.ObjectId,
        ref: "contest",
        default: null
    },

    score: {
        type: Number,
        default: 0,
        min: 0
    },

    errorMessage: {
        type: String,
        default: "",
        maxlength: 5000
    },

    testCasesPassed: {
        type: Number,
        default: 0,
        min: 0,
        validate: Number.isInteger
    },

    testCasesTotal: {
        type: Number,
        default: 0,
        min: 0,
        validate: Number.isInteger
    },

    pointsAwarded: {
        type: Number,
        default: 0,
        min: 0,
        validate: Number.isInteger
    },

    caseResults: {
        type: [caseResultSchema],
        default: [],
        validate: {
            validator: function (arr) {
                return arr.length <= 1000;
            },
            message: "Too many test case results"
        }
    },

    compileError: {
        message: {
            type: String,
            maxlength: 5000
        },
        stderr: {
            type: String,
            maxlength: 5000
        }
    },

    firstFailure: {
        index: Number,
        status: String,
        statusLabel: String,
        message: {
            type: String,
            maxlength: 5000
        },
        input: {
            type: String,
            maxlength: 5000
        },
        stderr: {
            type: String,
            maxlength: 5000
        }
    }

}, {
    timestamps: true
});


// Indexes

// User's submissions for a particular problem
submissionSchema.index({
    userId: 1,
    problemId: 1
});

// Contest leaderboard aggregation
submissionSchema.index({
    contestId: 1,
    status: 1,
    userId: 1,
    problemId: 1
});

// User's contest submission history
submissionSchema.index({
    userId: 1,
    contestId: 1,
    createdAt: -1
});

// Contest submissions in chronological order
submissionSchema.index({
    contestId: 1,
    createdAt: 1
});


const Submission = mongoose.model("submissions", submissionSchema);

module.exports = Submission;
