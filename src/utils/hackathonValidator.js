const mongoose = require("mongoose");

const validateHackathon = (data, isUpdate = false) => {
    const {
        title,
        description,
        startTime,
        endTime,
        registrationDeadline,
        minTeamSize,
        maxTeamSize,
        tracks,
        judges
    } = data;

    // On creation, core fields are strictly required
    if (!isUpdate) {
        if (!title || !description || !startTime || !endTime || !registrationDeadline) {
            throw new Error("Title, description, startTime, endTime, and registrationDeadline are required");
        }
    }

    // Title validation
    if (title !== undefined) {
        if (typeof title !== "string" || title.trim().length === 0) {
            throw new Error("Hackathon title must be a non-empty string");
        }
        if (title.trim().length < 3) {
            throw new Error("Hackathon title must contain at least 3 characters");
        }
        if (title.trim().length > 120) {
            throw new Error("Hackathon title cannot exceed 120 characters");
        }
    }

    // Description validation
    if (description !== undefined) {
        if (typeof description !== "string" || description.trim().length === 0) {
            throw new Error("Description must be a non-empty string");
        }
        if (description.trim().length > 5000) {
            throw new Error("Description cannot exceed 5000 characters");
        }
    }

    // Dates validation
    if (startTime !== undefined || endTime !== undefined || registrationDeadline !== undefined) {
        const start = startTime ? new Date(startTime) : null;
        const end = endTime ? new Date(endTime) : null;
        const deadline = registrationDeadline ? new Date(registrationDeadline) : null;

        if (start && isNaN(start.getTime())) {
            throw new Error("Invalid start time date format");
        }
        if (end && isNaN(end.getTime())) {
            throw new Error("Invalid end time date format");
        }
        if (deadline && isNaN(deadline.getTime())) {
            throw new Error("Invalid registration deadline date format");
        }

        if (start && end && end <= start) {
            throw new Error("End time must be after start time");
        }

        if (deadline && end && deadline > end) {
            throw new Error("Registration deadline cannot be after hackathon end time");
        }

        if (!isUpdate) {
            const now = new Date();
            if (start && start <= now) {
                throw new Error("Hackathon start time must be in the future");
            }
            if (deadline && deadline <= now) {
                throw new Error("Registration deadline must be in the future");
            }
        }
    }

    // Team sizes validation
    const minSize = minTeamSize !== undefined ? Number(minTeamSize) : 1;
    const maxSize = maxTeamSize !== undefined ? Number(maxTeamSize) : 4;

    if (minTeamSize !== undefined) {
        if (!Number.isInteger(minSize) || minSize < 1) {
            throw new Error("Minimum team size must be a positive integer (at least 1)");
        }
        if (minSize > 20) {
            throw new Error("Minimum team size cannot exceed 20 members");
        }
    }

    if (maxTeamSize !== undefined) {
        if (!Number.isInteger(maxSize) || maxSize < 1) {
            throw new Error("Maximum team size must be a positive integer");
        }
        if (maxSize > 50) {
            throw new Error("Maximum team size cannot exceed 50 members");
        }
        if (minTeamSize !== undefined && maxSize < minSize) {
            throw new Error("Maximum team size cannot be smaller than minimum team size");
        }
    }

    // Tracks validation
    if (tracks !== undefined) {
        if (!Array.isArray(tracks)) {
            throw new Error("Tracks must be an array");
        }
        for (const track of tracks) {
            if (!track || typeof track !== "object") {
                throw new Error("Each track must be an object with title and description");
            }
            if (!track.title || typeof track.title !== "string" || track.title.trim().length === 0) {
                throw new Error("Each track must have a valid non-empty title");
            }
        }
    }

    // Judges validation
    if (judges !== undefined) {
        if (!Array.isArray(judges)) {
            throw new Error("Judges must be an array of user IDs");
        }
        const judgeSet = new Set();
        for (const judgeId of judges) {
            const idStr = judgeId?._id ? judgeId._id.toString() : judgeId.toString();
            if (!mongoose.Types.ObjectId.isValid(idStr)) {
                throw new Error(`Invalid judge user ID: ${idStr}`);
            }
            if (judgeSet.has(idStr)) {
                throw new Error(`Duplicate judge user ID specified: ${idStr}`);
            }
            judgeSet.add(idStr);
        }
    }
};

module.exports = validateHackathon;
