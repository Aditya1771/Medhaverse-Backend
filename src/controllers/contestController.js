const mongoose = require("mongoose");
const Contest = require("../models/contest");
const Problem = require("../models/problems");
const User = require("../models/users");
const Submission = require("../models/submission");
const redisClient = require("../config/redis");
const validateContest = require("../utils/validator2");
const invalidateContestCache = require("../utils/contestCache");
const bcrypt = require("bcrypt");

// --- REDIS CACHE HELPERS (Fault-Tolerant System Design) ---
const getCachedData = async (key) => {
    try {
        if (!redisClient || !redisClient.isOpen) return null;
        const data = await redisClient.get(key);
        return data ? JSON.parse(data) : null;
    } catch (err) {
        console.warn(`[Redis Cache Read Error] ${key}:`, err.message);
        return null;
    }
};

const setCachedData = async (key, data, ttlSeconds = 60) => {
    try {
        if (!redisClient || !redisClient.isOpen) return;
        await redisClient.set(key, JSON.stringify(data), { EX: ttlSeconds });
    } catch (err) {
        console.warn(`[Redis Cache Write Error] ${key}:`, err.message);
    }
};


// Calculate contest status consistently with server time
const computeContestStatus = (startTime, endTime) => {
    const now = new Date();
    const start = new Date(startTime);
    const end = new Date(endTime);
    if (now < start) return 'upcoming';
    if (now >= end) return 'ended';
    return 'live';
};

// --- CONTROLLER ACTIONS ---


const createContest = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({
                message: "Please login first"
            });
        }

        validateContest(req.body);

        const {
            title,
            description,
            startTime,
            endTime,
            isPrivate,
            password,
            problems = []
        } = req.body;

        // Verify that all referenced problems actually exist
        const problemIds = problems.map(p => p.problemId);

        if (problemIds.length > 0) {
            const existingCount = await Problem.countDocuments({
                _id: { $in: problemIds }
            });

            if (existingCount !== problemIds.length) {
                return res.status(400).json({
                    message: "One or more problem IDs do not exist"
                });
            }
        }

        let hashedPassword;

        if (isPrivate === true) {
            hashedPassword = await bcrypt.hash(password, 12);
        }

        const contest = await Contest.create({
            title: title.trim(),
            description: description.trim(),
            startTime: new Date(startTime),
            endTime: new Date(endTime),
            isPrivate: !!isPrivate,
            password: hashedPassword,
            contestCreator: req.user._id,
            problems
        });

        await invalidateContestCache(contest._id);

        // Never expose the hashed password in the creation response
        const contestResponse = contest.toObject();
        delete contestResponse.password;

        return res.status(201).json({
            success: true,
            message: "Contest created successfully",
            contest: contestResponse
        });

    } catch (err) {
        console.error("Create Contest Error:", err);

        return res.status(400).json({
            success: false,
            message: err.message || "Unable to create contest"
        });
    }
};




const updateContest = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({
                message: "Please login first"
            });
        }

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                message: "Invalid contest ID"
            });
        }

        // Explicitly select password
        const contest = await Contest.findById(req.params.id)
            .select("+password");

        if (!contest) {
            return res.status(404).json({
                message: "Contest not found"
            });
        }

        if (
            String(contest.contestCreator) !== String(req.user._id) &&
            req.user.role !== "admin"
        ) {
            return res.status(403).json({
                message: "You are not authorized to update this contest"
            });
        }

        if (new Date() >= contest.startTime) {
            return res.status(400).json({
                message: "Contest cannot be updated after it starts"
            });
        }

        const allowedFields = [
            "title",
            "description",
            "startTime",
            "endTime",
            "isPrivate"
        ];

        const updates = {};

        allowedFields.forEach(field => {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        });

        const startTime = updates.startTime !== undefined
            ? new Date(updates.startTime)
            : contest.startTime;

        const endTime = updates.endTime !== undefined
            ? new Date(updates.endTime)
            : contest.endTime;

        if (
            isNaN(startTime.getTime()) ||
            isNaN(endTime.getTime()) ||
            endTime <= startTime
        ) {
            return res.status(400).json({
                message: "End time must be after start time"
            });
        }

        if (startTime <= new Date()) {
            return res.status(400).json({
                message: "Contest start time must be in the future"
            });
        }

        const isPrivate = updates.isPrivate !== undefined
            ? updates.isPrivate
            : contest.isPrivate;

        if (typeof isPrivate !== "boolean") {
            return res.status(400).json({
                message: "isPrivate must be boolean"
            });
        }

        // Handle private contest password
        const passwordProvided = Object.prototype.hasOwnProperty.call(
            req.body,
            "password"
        );

        if (isPrivate) {
            if (passwordProvided) {
                const password = req.body.password;

                if (
                    typeof password !== "string" ||
                    password.trim().length < 8 ||
                    Buffer.byteLength(password, "utf8") > 72
                ) {
                    return res.status(400).json({
                        message: "Password must be at least 8 characters and at most 72 bytes"
                    });
                }

                contest.password = await bcrypt.hash(password, 12);

            } else if (!contest.isPrivate || !contest.password) {
                return res.status(400).json({
                    message: "Password is required for private contests"
                });
            }
        } else {
            // Remove password when contest becomes public
            contest.password = undefined;
        }

        contest.title = updates.title ?? contest.title;
        contest.description = updates.description ?? contest.description;
        contest.startTime = startTime;
        contest.endTime = endTime;
        contest.isPrivate = isPrivate;

        // Document save runs schema validation
        await contest.save();

        await invalidateContestCache(req.params.id);

        const responseContest = contest.toObject();
        delete responseContest.password;

        return res.status(200).json({
            success: true,
            message: "Contest updated successfully",
            contest: responseContest
        });

    } catch (err) {
        console.error("Update Contest Error:", err);

        return res.status(500).json({
            success: false,
            message: err.message || "Unable to update contest"
        });
    }
};




const deleteContest = async (req, res) => {
    try {
        const contest = await Contest.findById(req.params.id);

        if (!contest) {
            return res.status(404).json({
                message: "Contest not found"
            });
        }

        // Only creator or admin can delete
        if (
            String(contest.contestCreator) !== String(req.user._id) &&
            req.user.role !== "admin"
        ) {
            return res.status(403).json({
                message: "You are not authorized to delete this contest"
            });
        }

        // Do not delete contests having submissions
        const submissionExists = await Submission.exists({
            contestId: contest._id
        });

        if (submissionExists) {
            return res.status(409).json({
                message: "Cannot delete contest because submissions already exist"
            });
        }

        await Contest.findByIdAndDelete(contest._id);

        // Remove contest from registered users' history
        await User.updateMany(
            { "contestHistory.contestId": contest._id },
            {
                $pull: {
                    contestHistory: {
                        contestId: contest._id
                    }
                }
            }
        );

        await invalidateContestCache(req.params.id);

        return res.status(200).json({
            success: true,
            message: "Contest deleted successfully"
        });

    } catch (err) {
        console.error("Delete Contest Error:", err);

        return res.status(500).json({
            message: "Unable to delete contest"
        });
    }
};



const addProblemToContest = async (req, res) => {
    try {
        const { problemId, points = 100 } = req.body;

        const contest = await Contest.findById(req.params.id);

        if (!contest) {
            return res.status(404).json({
                message: "Contest not found"
            });
        }

        // Authorization
        if (
            String(contest.contestCreator) !== String(req.user._id) &&
            req.user.role !== "admin"
        ) {
            return res.status(403).json({
                message: "You are not authorized to modify this contest"
            });
        }

        // Prevent modification after contest starts
        if (new Date() >= contest.startTime) {
            return res.status(400).json({
                message: "Cannot add problems after contest starts"
            });
        }

        // Validate problem ID
        if (!mongoose.isValidObjectId(problemId)) {
            return res.status(400).json({
                message: "Invalid problem ID"
            });
        }

        // Validate points
        if (!Number.isInteger(Number(points)) || Number(points) < 1) {
            return res.status(400).json({
                message: "Points must be a positive integer"
            });
        }

        // Check problem exists
        const problemExists = await Problem.exists({
            _id: problemId
        });

        if (!problemExists) {
            return res.status(404).json({
                message: "Problem not found"
            });
        }

        // Prevent duplicate problems
        const alreadyExists = contest.problems.some(
            p => String(p.problemId) === String(problemId)
        );

        if (alreadyExists) {
            return res.status(409).json({
                message: "Problem is already part of this contest"
            });
        }

        contest.problems.push({
            problemId,
            points: Number(points)
        });

        await contest.save();

        await invalidateContestCache(req.params.id);

        return res.status(200).json({
            success: true,
            message: "Problem added successfully",
            contest
        });

    } catch (err) {
        console.error("Add Problem Error:", err);

        return res.status(500).json({
            message: "Unable to add problem"
        });
    }
};


const removeProblemFromContest = async (req, res) => {
    try {
        const { problemId } = req.body;
        const contestId = req.params.id;

        const contest = await Contest.findById(contestId);

        if (!contest) {
            return res.status(404).json({
                message: "Contest not found"
            });
        }

        // Authorization
        if (
            String(contest.contestCreator) !== String(req.user._id) &&
            req.user.role !== "admin"
        ) {
            return res.status(403).json({
                message: "You are not authorized to modify this contest"
            });
        }

        // Prevent modification after contest starts
        if (new Date() >= contest.startTime) {
            return res.status(400).json({
                message: "Cannot remove problems after contest starts"
            });
        }

        // Validate problem ID
        if (!mongoose.isValidObjectId(problemId)) {
            return res.status(400).json({
                message: "Invalid problem ID"
            });
        }

        const problemExists = contest.problems.some(
            p => String(p.problemId) === String(problemId)
        );

        if (!problemExists) {
            return res.status(404).json({
                message: "This problem is not part of the selected contest"
            });
        }

        contest.problems = contest.problems.filter(
            p => String(p.problemId) !== String(problemId)
        );

        await contest.save();

        await invalidateContestCache(contestId);

        return res.status(200).json({
            success: true,
            message: "Problem removed successfully",
            contest
        });

    } catch (err) {
        console.error("Remove Problem Error:", err);

        return res.status(500).json({
            message: "Unable to remove problem"
        });
    }
};

// High-Throughput Cached Contest Catalog

const getAllContests = async (req, res) => {
    try {
        const userId = req.user?._id;
        const userIdStr = userId ? userId.toString() : null;

        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
        const skip = (page - 1) * limit;

        // Different cache for different users
       const cacheKey =`contest:all:${req.user?.role || "guest"}:${userIdStr || "guest"}:${page}:${limit}`;
        const cached = await getCachedData(cacheKey);

        const now = new Date();
        const serverTime = now.toISOString();

        if (cached && Array.isArray(cached.contests)) {
            const contests = cached.contests.map(c => {
                const isRegistered = userIdStr &&
                    Array.isArray(c.participants) &&
                    c.participants.some(
                        p => String(p._id || p) === userIdStr
                    );

                return {
                    ...c,
                    status: computeContestStatus(c.startTime, c.endTime),
                    isRegistered: !!isRegistered,
                    participantCount: c.participants?.length || 0,
                    participants: undefined
                };
            });

            res.setHeader("X-Server-Time", serverTime);

            return res.status(200).json({
                success: true,
                contests,
                pagination: cached.pagination,
                serverTime
            });
        }

        // Public contests are visible to everyone.
        // Private contests are visible only to their creator or participants.
        const filter = {};

        if (req.user?.role !== "admin") {
            filter.$or = [
                { isPrivate: false }
            ];

            if (userId) {
                filter.$or.push(
                    { contestCreator: userId },
                    { participants: userId }
                );
            }
        }

        const [contests, total] = await Promise.all([
            Contest.find(filter)
                .select("-password")
                .sort({ startTime: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),

            Contest.countDocuments(filter)
        ]);

        const responseContests = contests.map(c => {
            const isRegistered = userIdStr &&
                Array.isArray(c.participants) &&
                c.participants.some(
                    p => String(p) === userIdStr
                );

            return {
                ...c,
                status: computeContestStatus(c.startTime, c.endTime),
                isRegistered: !!isRegistered,
                participantCount: c.participants?.length || 0,
                participants: undefined
            };
        });

        const pagination = {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        };

        // Cache raw records for requester-specific formatting
        await setCachedData(
            cacheKey,
            { contests, pagination },
            20
        );

        res.setHeader("X-Server-Time", serverTime);

        return res.status(200).json({
            success: true,
            contests: responseContests,
            pagination,
            serverTime
        });

    } catch (err) {
        console.error("Get All Contests Error:", err);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch contests"
        });
    }
};


// Secured Single Contest Fetcher with Anti-Cheat Problem Redaction

const getContestById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid contest ID format"
            });
        }

        const cacheKey = `contest:${id}`;

        let contest = await getCachedData(cacheKey);

        if (!contest) {
            contest = await Contest.findById(id)
                .select("-password")
                .populate({
                    path: "problems.problemId",
                    select: "_id title description difficulty tags visibleTestCases startCode"
                })
                .lean();

            if (!contest) {
                return res.status(404).json({
                    message: "Contest not found"
                });
            }

            await setCachedData(cacheKey, contest, 30);
        }

        const now = new Date();
        const serverTime = now.toISOString();

        const status = computeContestStatus(
            contest.startTime,
            contest.endTime
        );

        const userId = req.user?._id;
        const userIdStr = userId ? userId.toString() : null;

        const isAdmin = req.user?.role === "admin";

        const isCreator = userIdStr &&
            String(contest.contestCreator) === userIdStr;

        const isRegistered = userIdStr &&
            Array.isArray(contest.participants) &&
            contest.participants.some(
                p => String(p._id || p) === userIdStr
            );

        // Private contest access protection
        if (
            contest.isPrivate &&
            !isAdmin &&
            !isCreator &&
            !isRegistered
        ) {
            return res.status(403).json({
                message: "You do not have access to this private contest"
            });
        }

        const isAdminOrCreator = isAdmin || isCreator;

        let sanitizedProblems = contest.problems || [];

        // Hide upcoming problems from participants and other users.
        if (status === "upcoming" && !isAdminOrCreator) {
            sanitizedProblems = sanitizedProblems.map((p, index) => ({
                _id: p._id,
                points: p.points || 100,
                problemId: {
                    _id: p.problemId?._id || p.problemId,
                    title: `Challenge ${String.fromCharCode(65 + index)} (Locked)`,
                    difficulty: "Hidden",
                    tags: ["Locked"]
                }
            }));
        }

        const responsePayload = {
            ...contest,
            status,
            problems: sanitizedProblems,
            isRegistered: !!isRegistered,
            participantCount: contest.participants?.length || 0,
            serverTime
        };

        // Never expose the participant IDs
        delete responsePayload.participants;
        delete responsePayload.password;

        res.setHeader("X-Server-Time", serverTime);

        return res.status(200).json({
            success: true,
            contest: responsePayload
        });

    } catch (err) {
        console.error("Get Contest By ID Error:", err);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch contest"
        });
    }
};


// Atomic Thread-Safe Registration with Concurrency Protection

const registerForContest = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                message: "Please login to register"
            });
        }

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "Invalid contest ID format"
            });
        }

        // Explicitly select password because schema uses select: false
        const contest = await Contest.findById(id)
            .select("+password startTime endTime participants isPrivate");

        if (!contest) {
            return res.status(404).json({
                message: "Contest not found"
            });
        }

        const now = new Date();

        // Registration deadline is contest end time
        if (now >= contest.endTime) {
            return res.status(400).json({
                message: "Registration is closed. Contest deadline has passed"
            });
        }

        // Check private contest password
        if (contest.isPrivate) {
            const { password } = req.body;

            if (!password) {
                return res.status(400).json({
                    message: "Contest password is required"
                });
            }

            if (!contest.password) {
                return res.status(500).json({
                    message: "Contest password is not configured"
                });
            }

            const isPasswordCorrect = await bcrypt.compare(
                password,
                contest.password
            );

            if (!isPasswordCorrect) {
                return res.status(401).json({
                    message: "Incorrect contest access key"
                });
            }
        }

        // Atomic registration:
        // Check contest is upcoming and user is not registered.
        const updatedContest = await Contest.findOneAndUpdate(
            {
                _id: id,
                endTime: { $gt: now },
                participants: { $ne: userId }
            },
            {
                $addToSet: {
                    participants: userId
                }
            },
            {
                new: true
            }
        );

        if (!updatedContest) {
            const latestContest = await Contest.findById(id);

            if (!latestContest) {
                return res.status(404).json({
                    message: "Contest not found"
                });
            }

            const alreadyRegistered = latestContest.participants.some(
                p => String(p) === String(userId)
            );

            if (alreadyRegistered) {
                return res.status(409).json({
                    message: "You are already registered for this contest"
                });
            }

            return res.status(400).json({
                message: "Registration is closed"
            });
        }

        // Update user's contest history
        const userUpdate = await User.updateOne(
            { _id: userId },
            {
                $addToSet: {
                    contestHistory: {
                        contestId: contest._id
                    }
                }
            }
        );

        // Roll back registration if user record was not updated
        if (userUpdate.matchedCount === 0) {
            await Contest.updateOne(
                { _id: id },
                {
                    $pull: {
                        participants: userId
                    }
                }
            );

            return res.status(404).json({
                message: "User not found"
            });
        }

        // Invalidate caches
        await invalidateContestCache(id);

        return res.status(200).json({
            success: true,
            message: "Registered successfully",
            contestId: id
        });

    } catch (err) {
        console.error("Register Contest Error:", err);

        return res.status(500).json({
            success: false,
            message: "Unable to register for contest"
        });
    }
};


const getRegisteredContests = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({ message: "Please login first" });
        }

        const contests = await Contest.find({ participants: req.user._id })
            .select("-password")
            .sort({ startTime: -1 })
            .lean({ virtuals: true });

        const enriched = contests.map(c => ({
            ...c,
            status: computeContestStatus(c.startTime, c.endTime),
            isRegistered: true,
            participantCount: c.participants?.length || 0,
            participants: undefined
        }));

        res.status(200).json(enriched);
    } catch (err) {
        res.status(500).json({ message: "Error: " + err.message });
    }
};

// High Performance Leaderboard Engine with Problem Deduplication & Redis Caching
const getContestLeaderboard = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({ message: "Please login first" });
        }

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid contest ID format" });
        }

        const contest = await Contest.findById(id)
            .select("startTime endTime contestCreator title participants isPrivate");

        if (!contest) {
            return res.status(404).json({ message: "Contest not found" });
        }

        const now = new Date();
        const isEnded = now >= contest.endTime;

        const isAdminOrCreator =
            req.user.role === "admin" ||
            contest.contestCreator.toString() === userId.toString();

        const isRegistered = contest.participants.some(
            participant => participant.toString() === userId.toString()
        );

        // Check private access first
        if (contest.isPrivate && !isRegistered && !isAdminOrCreator) {
            return res.status(403).json({
                message: "You are not authorized to view this leaderboard"
            });
        }

        // Then check leaderboard reveal time
        if (!isEnded && !isAdminOrCreator) {
            return res.status(403).json({
                message: "Leaderboard will be revealed once the contest concludes.",
                revealTime: contest.endTime,
                serverTime: now.toISOString()
            });
        }

        const cacheKey = `contest:leaderboard:${id}`;
        const cachedLeaderboard = await getCachedData(cacheKey);

        if (cachedLeaderboard) {
            return res.status(200).json(cachedLeaderboard);
        }

        const rawLeaderboard = await Submission.aggregate([
            {
                $match: {
                    contestId: new mongoose.Types.ObjectId(id),
                    status: "accepted"
                }
            },
            // One score per user per problem
            {
                $group: {
                    _id: {
                        userId: "$userId",
                        problemId: "$problemId"
                    },
                    pointsAwarded: { $max: "$pointsAwarded" },
                    firstSolvedAt: { $min: "$createdAt" }
                }
            },
            // Calculate total score and contest finish time
            {
                $group: {
                    _id: "$_id.userId",
                    totalPoints: { $sum: "$pointsAwarded" },
                    problemsSolved: { $sum: 1 },
                    finishTime: { $max: "$firstSolvedAt" }
                }
            },
            {
                $sort: {
                    totalPoints: -1,
                    finishTime: 1
                }
            },
            {
                $lookup: {
                    from: User.collection.name,
                    localField: "_id",
                    foreignField: "_id",
                    as: "userDetails"
                }
            },
            { $unwind: "$userDetails" },
            {
                $project: {
                    _id: 1,
                    totalPoints: 1,
                    problemsSolved: 1,
                    finishTime: 1,
                    "userDetails.firstName": 1,
                    "userDetails.lastName": 1,
                    "userDetails.profilePicture": 1,
                    "userDetails.contestRating": 1
                }
            }
        ]);

        // Add registered participants who have not solved any problem
        const scoredUserIds = new Set(
            rawLeaderboard.map(entry => entry._id.toString())
        );

        const zeroScoreUserIds = contest.participants.filter(
            participant => !scoredUserIds.has(participant.toString())
        );

        if (zeroScoreUserIds.length > 0) {
            const zeroScoreUsers = await User.find({
                _id: { $in: zeroScoreUserIds }
            }).select("firstName lastName profilePicture contestRating").lean();

            zeroScoreUsers.forEach(user => {
                rawLeaderboard.push({
                    _id: user._id,
                    totalPoints: 0,
                    problemsSolved: 0,
                    finishTime: null,
                    userDetails: user
                });
            });
        }

        // Final sorting: score descending, finish time ascending
        rawLeaderboard.sort((a, b) => {
            if (b.totalPoints !== a.totalPoints) {
                return b.totalPoints - a.totalPoints;
            }

            if (a.finishTime && b.finishTime) {
                return new Date(a.finishTime) - new Date(b.finishTime);
            }

            if (a.finishTime) return -1;
            if (b.finishTime) return 1;

            return a._id.toString().localeCompare(b._id.toString());
        });

        const rankedLeaderboard = rawLeaderboard.map((entry, index) => {
            const details = entry.userDetails || {};
            return {
                _id: entry._id,
                userId: entry._id,
                rank: index + 1,
                totalPoints: entry.totalPoints || 0,
                problemsSolved: entry.problemsSolved || 0,
                finishTime: entry.finishTime,
                lastSubmission: entry.finishTime,
                firstName: details.firstName || "Anonymous",
                lastName: details.lastName || "",
                profilePicture: details.profilePicture || null,
                contestRating: details.contestRating || 1200,
                userDetails: {
                    _id: entry._id,
                    firstName: details.firstName || "Anonymous",
                    lastName: details.lastName || "",
                    profilePicture: details.profilePicture || null,
                    contestRating: details.contestRating || 1200
                }
            };
        });

        const ttl = isEnded ? 86400 : 15;

        await setCachedData(cacheKey, rankedLeaderboard, ttl);

        res.status(200).json(rankedLeaderboard);

    } catch (err) {
        res.status(500).json({ message: "Error: " + err.message });
    }
};

// User's Submissions Log for a Specific Contest
const getMyContestSubmissions = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({ message: "Please login first" });
        }

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid Contest ID format" });
        }

        const contest = await Contest.findById(id)
            .select("participants contestCreator isPrivate");

        if (!contest) {
            return res.status(404).json({ message: "Contest not found" });
        }

        const isAdminOrCreator =
            req.user.role === "admin" ||
            contest.contestCreator.toString() === userId.toString();

        const isRegistered = contest.participants.some(
            participant => participant.toString() === userId.toString()
        );

        if (contest.isPrivate && !isRegistered && !isAdminOrCreator) {
            return res.status(403).json({
                message: "You are not authorized to access this contest"
            });
        }

        const submissions = await Submission.find({
            userId,
            contestId: id
        })
            .select("_id problemId status runtime memory pointsAwarded createdAt language errorMessage testCasesPassed testCasesTotal")
            .populate("problemId", "title difficulty")
            .sort({ createdAt: -1 })
            .lean();

        res.status(200).json(submissions);

    } catch (err) {
        res.status(500).json({
            message: "Error fetching submissions: " + err.message
        });
    }
};

// High-Level Contest Metrics for Dynamic Dashboard HUD
const getContestStats = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({ message: "Please login first" });
        }

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid Contest ID format" });
        }

        const contest = await Contest.findById(id)
            .select("participants problems startTime endTime isPrivate contestCreator");

        if (!contest) {
            return res.status(404).json({ message: "Contest not found" });
        }

        const isAdminOrCreator =
            req.user.role === "admin" ||
            contest.contestCreator.toString() === userId.toString();

        const isRegistered = contest.participants.some(
            participant => participant.toString() === userId.toString()
        );

        if (contest.isPrivate && !isRegistered && !isAdminOrCreator) {
            return res.status(403).json({
                message: "You are not authorized to view contest statistics"
            });
        }

        const cacheKey = `contest:stats:${id}`;
        let cached = await getCachedData(cacheKey);

        if (!cached) {
            const [totalSubmissions, acceptedSubmissions] = await Promise.all([
                Submission.countDocuments({ contestId: id }),
                Submission.countDocuments({
                    contestId: id,
                    status: "accepted"
                })
            ]);

            cached = {
                totalSubmissions,
                acceptedSubmissions
            };

            await setCachedData(cacheKey, cached, 30);
        }

        const stats = {
            totalParticipants: contest.participants.length,
            totalProblems: contest.problems.length,
            totalSubmissions: cached.totalSubmissions,
            acceptedSubmissions: cached.acceptedSubmissions,
            status: computeContestStatus(contest.startTime, contest.endTime),
            serverTime: new Date().toISOString()
        };

        res.status(200).json(stats);

    } catch (err) {
        res.status(500).json({
            message: "Error: " + err.message
        });
    }
};

const getServerTime = (req, res) => {
    res.status(200).json({ serverTime: new Date().toISOString() });
};

module.exports = {
    createContest,
    updateContest,
    deleteContest,
    getAllContests,
    getContestById,
    addProblemToContest,
    removeProblemFromContest,
    registerForContest,
    getRegisteredContests,
    getContestLeaderboard,
    getMyContestSubmissions,
    getContestStats,
    getServerTime
};
