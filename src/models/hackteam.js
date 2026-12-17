const mongoose = require("mongoose");
const { Schema } = mongoose;

const teamSchema = new Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    hackathonId: {
        type: Schema.Types.ObjectId,
        ref: 'hackathon',
        required: true
    },
    leader: {
        type: Schema.Types.ObjectId,
        ref: 'user',
        required: true
    },
    members: [{
        type: Schema.Types.ObjectId,
        ref: 'user'
    }],
    inviteCode: {
        type: String,
        unique: true
    }
}, { timestamps: true });

teamSchema.index({ hackathonId: 1, members: 1 });
teamSchema.index({ hackathonId: 1, leader: 1 });
const Team = mongoose.model("team", teamSchema);

module.exports = Team;