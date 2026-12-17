const mongoose = require("mongoose");
const { Schema } = mongoose;

const hackathonSchema = new Schema({
    title: {
        type: String,
        required: [true, "Hackathon title is required"],
        trim: true
    },
    slug: { 
        type: String, 
        unique: true, 
        lowercase: true 
    },
    description: {
        type: String,
        required: true
    },
    bannerImage: String,
    rules: String,
    startTime: {
        type: Date,
        required: true
    },
    endTime: {
        type: Date,
        required: true
    },
    registrationDeadline: {
        type: Date,
        required: true
    },
    // Hackathons can have tracks like "AI", "Fintech", "Open Innovation"
    tracks: [{
        title: String,
        description: String,
        prizes: String
    }],
    minTeamSize: {
        type: Number,
        default: 1
    },
    maxTeamSize: {
        type: Number,
        default: 4
    },
    organizer: {
        type: Schema.Types.ObjectId,
        ref: 'user',
        required: true
    },
    // List of judges who can grade submissions
    judges: [{
        type: Schema.Types.ObjectId,
        ref: 'user'
    }],
    participants: [{
        type: Schema.Types.ObjectId,
        ref: 'user'
    }]
}, { 
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Status Virtual
hackathonSchema.virtual("status").get(function() {
    const now = new Date();
    if (now < this.startTime) return 'upcoming';
    if (now > this.endTime) return 'ended';
    return 'ongoing';
});

// Validation
hackathonSchema.pre("save", async function () {
    // No 'next function'
    if (this.endTime <= this.startTime) {
        throw new Error("End time must be after start time");
    }
    // Note: No next() call here. Mongoose waits for the function to finish.
});

// Compound & Covered Indexes for high-throughput queries
hackathonSchema.index({ startTime: -1 });
hackathonSchema.index({ registrationDeadline: 1 });
hackathonSchema.index({ organizer: 1 });
hackathonSchema.index({ participants: 1 });
hackathonSchema.index({ judges: 1 });

const Hackathon = mongoose.model("hackathon", hackathonSchema);
module.exports = Hackathon;