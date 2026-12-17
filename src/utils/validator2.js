const mongoose = require("mongoose");

const validateContest = (data) => {
    const {
        title,
        description,
        startTime,
        endTime,
        isPrivate,
        password,
        problems
    } = data;

    // Required fields validation
    if (!title || !description || !startTime || !endTime) {
        throw new Error("Title, description, startTime and endTime are required");
    }

    // Title validation
    if (typeof title !== "string" || title.trim().length === 0) {
        throw new Error("Contest title must be a valid string");
    }

    if (title.trim().length < 3) {
        throw new Error("Contest title must contain at least 3 characters");
    }

    if (title.trim().length > 100) {
        throw new Error("Contest title cannot exceed 100 characters");
    }

    // Description validation
    if (typeof description !== "string" || description.trim().length === 0) {
        throw new Error("Contest description must be a valid string");
    }

    if (description.trim().length > 2000) {
        throw new Error("Description cannot exceed 2000 characters");
    }

    // Date validation
    const start = new Date(startTime);
    const end = new Date(endTime);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        throw new Error("Invalid contest date");
    }

    if (end <= start) {
        throw new Error("End time must be after start time");
    }

    if (start <= new Date()) {
        throw new Error("Contest start time must be in the future");
    }

    // Private contest validation
    if (isPrivate !== undefined && typeof isPrivate !== "boolean") {
        throw new Error("isPrivate must be true or false");
    }

    if (isPrivate === true) {
        if (!password || typeof password !== "string") {
            throw new Error("Password is required for private contests");
        }

        if (password.length < 8) {
            throw new Error("Password must contain at least 8 characters");
        }

        if (Buffer.byteLength(password, "utf8") > 72) {
            throw new Error("Password cannot exceed 72 bytes");
        }
    }

    if (isPrivate !== true && password) {
        throw new Error("Public contests cannot have a password");
    }

    // Problems validation
    if (!problems || !Array.isArray(problems) || problems.length === 0) {
        throw new Error("Contest must contain at least one problem");
    }

    if (problems.length > 100) {
        throw new Error("Maximum 100 problems allowed in a contest");
    }

    const problemIds = [];

    for (const problem of problems) {
        if (!problem || !problem.problemId) {
            throw new Error("Problem ID is required");
        }

        if (!mongoose.Types.ObjectId.isValid(problem.problemId)) {
            throw new Error("Invalid problem ID");
        }

        if (
            problem.points !== undefined &&
            (!Number.isInteger(problem.points) || problem.points <= 0)
        ) {
            throw new Error("Problem points must be a positive integer");
        }

        problemIds.push(problem.problemId.toString());
    }

    // Duplicate problem validation
    if (new Set(problemIds).size !== problemIds.length) {
        throw new Error("Duplicate problems are not allowed");
    }
};

module.exports = validateContest;
