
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
        trim: true,
        minLength: 10,
        maxLength: 2000
    },

    startTime: {
        type: Date,
        required: [true, "Start time is required"]
    },

    endTime: {
        type: Date,
        required: [true, "End time is required"]
    },

    problems: [{
        problemId: {
            type: Schema.Types.ObjectId,
            ref: "problem",
            required: true
        },
        points: {
            type: Number,
            required: true,
            default: 100,
            min: [1, "Points must be at least 1"],
            validate: {
                validator: Number.isInteger,
                message: "Points must be an integer"
            }
        }
    }],

    contestCreator: {
        type: Schema.Types.ObjectId,
        ref: "user",
        required: true
    },

    participants: [{
        type: Schema.Types.ObjectId,
        ref: "user"
    }],

    isPrivate: {
        type: Boolean,
        default: false
    },

    password: {
        type: String,
        select: false,
        required: function () {
            return this.isPrivate;
        }
    }

}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});


// Contest status virtual
contestSchema.virtual("status").get(function () {
    const now = new Date();

    if (now < this.startTime) return "upcoming";
    if (now >= this.endTime) return "ended";

    return "live";
});


// Date and password validation
contestSchema.pre("validate", function () {

    if (this.startTime && this.endTime &&
        this.endTime <= this.startTime) {
        this.invalidate(
            "endTime",
            "End time must be after start time"
        );
    }

    if (!this.isPrivate) {
        this.password = undefined;
    }

});


// Indexes
contestSchema.index({ startTime: 1, endTime: 1 });
contestSchema.index({ "problems.problemId": 1 });
contestSchema.index({ participants: 1 });
contestSchema.index({ contestCreator: 1 });

const Contest = mongoose.model("contest", contestSchema);

module.exports = Contest;
