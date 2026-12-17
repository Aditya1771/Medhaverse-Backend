const mongoose = require("mongoose");
const Hackathon = require("../models/hackathon");
const Team = require("../models/hackteam");
const HackathonSubmission = require("../models/hacksubmission");
const User = require("../models/users");
const crypto = require("crypto");
const slugify = require("slugify");
const redisClient = require("../config/redis");
const validateHackathon = require("../utils/hackathonValidator");
const invalidateHackathonCache = require("../utils/hackathonCache");

// Helper to keep consistency with your other controllers
const normalizeString = (str) => {
    if (!str) return "";
    return str.toString().replace(/\r\n/g, "\n").replace(/\r/g, "\n")
        .split('\n').map(line => line.trimEnd()).join('\n').trim();
};

// --- REDIS CACHE HELPERS (Fault-Tolerant System Design) ---
const getCachedData = async (key) => {
    try {
        if (!redisClient || !redisClient.isOpen) return null;
        const data = await redisClient.get(key);
        return data ? JSON.parse(data) : null;
    } catch (err) {
        console.warn(`[Redis Hackathon Read Warning] ${key}:`, err.message);
        return null;
    }
};

const setCachedData = async (key, data, ttlSeconds = 60) => {
    try {
        if (!redisClient || !redisClient.isOpen) return;
        await redisClient.set(key, JSON.stringify(data), { EX: ttlSeconds });
    } catch (err) {
        console.warn(`[Redis Hackathon Write Warning] ${key}:`, err.message);
    }
};

// Server-time aligned status computation
const computeHackathonStatus = (startTime, endTime) => {
    const now = new Date();
    const start = new Date(startTime);
    const end = new Date(endTime);
    if (now < start) return 'upcoming';
    if (now >= end) return 'ended';
    return 'ongoing';
};

// =================================================================
// 1. ADMIN / ORGANIZER CONTROLLERS
// =================================================================

const createHackathon = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({
                success: false,
                message: "Please login first"
            });
        }

        // Validate payload according to schema rules
        validateHackathon(req.body, false);

        const {
            title,
            description,
            startTime,
            endTime,
            registrationDeadline,
            tracks = [],
            minTeamSize = 1,
            maxTeamSize = 4,
            judges = [],
            bannerImage,
            rules
        } = req.body;

        // Verify judges exist if provided
        if (Array.isArray(judges) && judges.length > 0) {
            const judgeIds = judges.map(j => j?._id || j);
            const existingJudges = await User.countDocuments({ _id: { $in: judgeIds } });
            if (existingJudges !== judgeIds.length) {
                return res.status(400).json({
                    success: false,
                    message: "One or more assigned judge user IDs do not exist"
                });
            }
        }

        // Generate unique slug
        const baseSlug = slugify(title, { lower: true, strict: true }) || "hackathon";
        const slug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;

        const hackathon = await Hackathon.create({
            title: normalizeString(title),
            slug,
            description: normalizeString(description),
            bannerImage,
            rules: rules ? normalizeString(rules) : undefined,
            startTime: new Date(startTime),
            endTime: new Date(endTime),
            registrationDeadline: new Date(registrationDeadline),
            tracks: tracks.map(t => ({
                title: normalizeString(t.title),
                description: normalizeString(t.description || ""),
                prizes: normalizeString(t.prizes || "")
            })),
            minTeamSize: Number(minTeamSize),
            maxTeamSize: Number(maxTeamSize),
            organizer: req.user._id,
            judges: judges.map(j => j?._id || j),
            participants: []
        });

        // Invalidate catalog caches
        await invalidateHackathonCache(hackathon._id);

        return res.status(201).json({
            success: true,
            message: "Hackathon created successfully",
            hackathon
        });
    } catch (err) {
        console.error("Create Hackathon Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to create hackathon"
        });
    }
};

const updateHackathon = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({
                success: false,
                message: "Please login first"
            });
        }

        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const hackathon = await Hackathon.findById(id);
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Hackathon not found"
            });
        }

        // Authorization check: Only organizer or admin
        const isOrganizer = String(hackathon.organizer) === String(req.user._id);
        const isAdmin = req.user.role === "admin";
        if (!isOrganizer && !isAdmin) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to update this hackathon"
            });
        }

        // Prevent modifying timing parameters once hackathon is ongoing or ended
        const now = new Date();
        if (now >= hackathon.startTime && (req.body.startTime || req.body.endTime)) {
            return res.status(400).json({
                success: false,
                message: "Cannot modify competition start or end timings once hackathon is underway"
            });
        }

        // Validate updates
        validateHackathon(req.body, true);

        // Allowed update fields
        const allowedFields = [
            "title", "description", "bannerImage", "rules",
            "startTime", "endTime", "registrationDeadline",
            "tracks", "minTeamSize", "maxTeamSize", "judges"
        ];

        allowedFields.forEach(field => {
            if (req.body[field] !== undefined) {
                if (field === "title" || field === "description" || field === "rules") {
                    hackathon[field] = normalizeString(req.body[field]);
                } else if (field === "startTime" || field === "endTime" || field === "registrationDeadline") {
                    hackathon[field] = new Date(req.body[field]);
                } else if (field === "minTeamSize" || field === "maxTeamSize") {
                    hackathon[field] = Number(req.body[field]);
                } else {
                    hackathon[field] = req.body[field];
                }
            }
        });

        await hackathon.save();

        // Invalidate Redis caches
        await invalidateHackathonCache(id);

        return res.status(200).json({
            success: true,
            message: "Hackathon updated successfully",
            hackathon
        });
    } catch (err) {
        console.error("Update Hackathon Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to update hackathon"
        });
    }
};

const deleteHackathon = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({
                success: false,
                message: "Please login first"
            });
        }

        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const hackathon = await Hackathon.findById(id);
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Hackathon not found"
            });
        }

        // Authorization check
        const isOrganizer = String(hackathon.organizer) === String(req.user._id);
        const isAdmin = req.user.role === "admin";
        if (!isOrganizer && !isAdmin) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to delete this hackathon"
            });
        }

        // Submissions check: Avoid deleting if submissions exist unless admin overrides
        const submissionExists = await HackathonSubmission.exists({ hackathonId: id });
        if (submissionExists && !isAdmin) {
            return res.status(409).json({
                success: false,
                message: "Cannot delete hackathon because project submissions already exist"
            });
        }

        // Atomic cascade cleanup
        await Promise.all([
            Team.deleteMany({ hackathonId: id }),
            HackathonSubmission.deleteMany({ hackathonId: id }),
            Hackathon.findByIdAndDelete(id)
        ]);

        await invalidateHackathonCache(id);

        return res.status(200).json({
            success: true,
            message: "Hackathon and associated team records deleted successfully"
        });
    } catch (err) {
        console.error("Delete Hackathon Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to delete hackathon"
        });
    }
};

const addJudgeToHackathon = async (req, res) => {
    try {
        const { id } = req.params;
        const { judgeId } = req.body;

        if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(judgeId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid ID format"
            });
        }

        const hackathon = await Hackathon.findById(id);
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Hackathon not found"
            });
        }

        // Check rights
        if (String(hackathon.organizer) !== String(req.user._id) && req.user.role !== "admin") {
            return res.status(403).json({
                success: false,
                message: "Not authorized to modify judges"
            });
        }

        // Verify judge exists in database
        const judgeUser = await User.findById(judgeId).select("_id firstName lastName").lean();
        if (!judgeUser) {
            return res.status(404).json({
                success: false,
                message: "Specified judge user does not exist"
            });
        }

        if (hackathon.judges.some(j => j.toString() === judgeId.toString())) {
            return res.status(409).json({
                success: false,
                message: "User is already an assigned judge for this hackathon"
            });
        }

        hackathon.judges.push(judgeId);
        await hackathon.save();

        await invalidateHackathonCache(id);

        return res.status(200).json({
            success: true,
            message: "Judge added successfully",
            judge: judgeUser
        });
    } catch (err) {
        console.error("Add Judge Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to add judge"
        });
    }
};

// =================================================================
// 2. PUBLIC / USER CONTROLLERS (High-Throughput Cached Endpoints)
// =================================================================

const getAllHackathons = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
        const skip = (page - 1) * limit;
        const statusFilter = req.query.status || "all";

        const userId = req.user?._id;
        const userIdStr = userId ? userId.toString() : null;

        // Cache Key partitioned by role, pagination, and filter
        const cacheKey = `hackathon:all:${req.user?.role || "guest"}:${page}:${limit}:${statusFilter}`;
        const cached = await getCachedData(cacheKey);

        const now = new Date();
        const serverTime = now.toISOString();

        if (cached && Array.isArray(cached.hackathons)) {
            const hackathons = cached.hackathons.map(h => {
                const isRegistered = userIdStr &&
                    Array.isArray(h.participants) &&
                    h.participants.some(p => String(p._id || p) === userIdStr);

                return {
                    ...h,
                    status: computeHackathonStatus(h.startTime, h.endTime),
                    isRegistered: !!isRegistered,
                    participantCount: h.participants?.length || 0,
                    participants: undefined // Avoid sending full participant arrays
                };
            });

            res.setHeader("X-Server-Time", serverTime);

            if (req.query.page || req.query.limit) {
                return res.status(200).json({
                    success: true,
                    hackathons,
                    pagination: cached.pagination,
                    serverTime
                });
            }

            return res.status(200).json(hackathons);
        }

        // Build MongoDB filter
        const query = {};
        if (statusFilter === "upcoming") {
            query.startTime = { $gt: now };
        } else if (statusFilter === "ongoing") {
            query.startTime = { $lte: now };
            query.endTime = { $gt: now };
        } else if (statusFilter === "ended") {
            query.endTime = { $lte: now };
        }

        const [hackathons, total] = await Promise.all([
            Hackathon.find(query)
                .populate('organizer', 'firstName lastName avatar emailId')
                .populate('judges', 'firstName lastName avatar emailId')
                .sort({ startTime: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Hackathon.countDocuments(query)
        ]);

        const pagination = {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        };

        // Cache raw items for 30 seconds
        await setCachedData(cacheKey, { hackathons, pagination }, 30);

        const responseHackathons = hackathons.map(h => {
            const isRegistered = userIdStr &&
                Array.isArray(h.participants) &&
                h.participants.some(p => String(p._id || p) === userIdStr);

            return {
                ...h,
                status: computeHackathonStatus(h.startTime, h.endTime),
                isRegistered: !!isRegistered,
                participantCount: h.participants?.length || 0,
                participants: undefined
            };
        });

        res.setHeader("X-Server-Time", serverTime);

        // If client specifically requests pagination parameters, return wrapped response
        if (req.query.page || req.query.limit) {
            return res.status(200).json({
                success: true,
                hackathons: responseHackathons,
                pagination,
                serverTime
            });
        }

        // Default response: Return array directly for existing frontend components
        return res.status(200).json(responseHackathons);
    } catch (err) {
        console.error("Get All Hackathons Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve hackathons list"
        });
    }
};

const getHackathonById = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const cacheKey = `hackathon:${id}`;
        let hackathon = await getCachedData(cacheKey);

        if (!hackathon) {
            hackathon = await Hackathon.findById(id)
                .populate('organizer', 'firstName lastName avatar emailId')
                .populate('judges', 'firstName lastName avatar emailId')
                .lean();

            if (!hackathon) {
                return res.status(404).json({
                    success: false,
                    message: "Hackathon not found"
                });
            }

            await setCachedData(cacheKey, hackathon, 60);
        }

        const now = new Date();
        const serverTime = now.toISOString();
        const status = computeHackathonStatus(hackathon.startTime, hackathon.endTime);

        const userId = req.user?._id;
        const userIdStr = userId ? userId.toString() : null;

        const isRegistered = userIdStr &&
            Array.isArray(hackathon.participants) &&
            hackathon.participants.some(p => String(p._id || p) === userIdStr);

        const isJudge = userIdStr &&
            Array.isArray(hackathon.judges) &&
            hackathon.judges.some(j => String(j._id || j) === userIdStr);

        const isOrganizer = userIdStr &&
            String(hackathon.organizer?._id || hackathon.organizer) === userIdStr;

        const responsePayload = {
            ...hackathon,
            status,
            isRegistered: !!isRegistered,
            isJudge: !!isJudge,
            isOrganizer: !!isOrganizer,
            participantCount: hackathon.participants?.length || 0,
            serverTime
        };

        // Redact massive participant ID arrays to keep payloads lightweight
        delete responsePayload.participants;

        res.setHeader("X-Server-Time", serverTime);
        return res.status(200).json({
            success: true,
            hackathon: responsePayload,
            ...responsePayload
        });
    } catch (err) {
        console.error("Get Hackathon By ID Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve hackathon details"
        });
    }
};

const registerForHackathon = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Please login to register"
            });
        }

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const now = new Date();

        // Atomic registration with deadline verification guard
        const updated = await Hackathon.findOneAndUpdate(
            {
                _id: id,
                registrationDeadline: { $gte: now },
                endTime: { $gt: now },
                participants: { $ne: userId }
            },
            {
                $addToSet: { participants: userId }
            },
            { new: true }
        );

        if (!updated) {
            const hackathon = await Hackathon.findById(id).select("registrationDeadline endTime participants").lean();
            if (!hackathon) {
                return res.status(404).json({
                    success: false,
                    message: "Hackathon not found"
                });
            }

            if (now > new Date(hackathon.registrationDeadline)) {
                return res.status(400).json({
                    success: false,
                    message: "Registration period for this hackathon has concluded"
                });
            }

            if (now >= new Date(hackathon.endTime)) {
                return res.status(400).json({
                    success: false,
                    message: "This hackathon has already ended"
                });
            }

            const isAlreadyRegistered = hackathon.participants.some(p => p.toString() === userId.toString());
            if (isAlreadyRegistered) {
                return res.status(409).json({
                    success: false,
                    message: "You are already registered for this hackathon"
                });
            }

            return res.status(400).json({
                success: false,
                message: "Registration is not available at this time"
            });
        }

        // Invalidate Redis caches
        await invalidateHackathonCache(id);

        return res.status(200).json({
            success: true,
            message: "Successfully registered for the hackathon"
        });
    } catch (err) {
        console.error("Register Hackathon Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to process hackathon registration"
        });
    }
};

// =================================================================
// 3. TEAM MANAGEMENT CONTROLLERS
// =================================================================

const createTeam = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const { teamName } = req.body;
        const userId = req.user._id;

        if (!mongoose.isValidObjectId(hackathonId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        if (!teamName || typeof teamName !== "string" || teamName.trim().length < 2) {
            return res.status(400).json({
                success: false,
                message: "Team name must contain at least 2 characters"
            });
        }

        const hackathon = await Hackathon.findById(hackathonId).select("startTime endTime registrationDeadline participants").lean();
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Hackathon not found"
            });
        }

        const now = new Date();
        if (now >= new Date(hackathon.endTime)) {
            return res.status(400).json({
                success: false,
                message: "Cannot create teams after the hackathon has ended"
            });
        }

        // User must be registered for the hackathon
        const isRegistered = hackathon.participants.some(p => p.toString() === userId.toString());
        if (!isRegistered) {
            return res.status(403).json({
                success: false,
                message: "You must register for the hackathon before forming a team"
            });
        }

        // Check if user is already in a team for this hackathon
        const existingTeam = await Team.exists({ hackathonId, members: userId });
        if (existingTeam) {
            return res.status(409).json({
                success: false,
                message: "You are already a member of a team for this hackathon"
            });
        }

        // Generate unique 6-character cryptographic invite code
        let inviteCode = "";
        let codeExists = true;
        while (codeExists) {
            inviteCode = crypto.randomBytes(3).toString('hex').toUpperCase();
            codeExists = await Team.exists({ inviteCode });
        }

        const team = await Team.create({
            name: normalizeString(teamName),
            hackathonId,
            leader: userId,
            members: [userId],
            inviteCode
        });

        const populatedTeam = await Team.findById(team._id)
            .populate('leader', 'firstName lastName avatar emailId')
            .populate('members', 'firstName lastName avatar emailId');

        return res.status(201).json({
            success: true,
            message: "Team created successfully",
            team: populatedTeam
        });
    } catch (err) {
        console.error("Create Team Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to create team"
        });
    }
};

const joinTeam = async (req, res) => {
    try {
        const { inviteCode } = req.body;
        const userId = req.user._id;

        if (!inviteCode || typeof inviteCode !== "string") {
            return res.status(400).json({
                success: false,
                message: "Team invite code is required"
            });
        }

        const cleanCode = inviteCode.trim().toUpperCase();
        const team = await Team.findOne({ inviteCode: cleanCode });
        if (!team) {
            return res.status(404).json({
                success: false,
                message: "Invalid or expired team invite code"
            });
        }

        const hackathon = await Hackathon.findById(team.hackathonId).select("endTime registrationDeadline maxTeamSize participants").lean();
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Associated hackathon not found"
            });
        }

        const now = new Date();
        if (now >= new Date(hackathon.endTime)) {
            return res.status(400).json({
                success: false,
                message: "Cannot join teams: hackathon has concluded"
            });
        }

        // Verify registration
        const isRegistered = hackathon.participants.some(p => p.toString() === userId.toString());
        if (!isRegistered) {
            return res.status(403).json({
                success: false,
                message: "You must register for the hackathon before joining a team"
            });
        }

        // Verify user is not already in a team for this hackathon
        const inAnotherTeam = await Team.exists({ hackathonId: team.hackathonId, members: userId });
        if (inAnotherTeam) {
            return res.status(409).json({
                success: false,
                message: "You are already a member of a team in this hackathon"
            });
        }

        // Atomic join with team capacity constraint check
        const updatedTeam = await Team.findOneAndUpdate(
            {
                _id: team._id,
                members: { $ne: userId },
                $expr: { $lt: [{ $size: "$members" }, hackathon.maxTeamSize] }
            },
            {
                $addToSet: { members: userId }
            },
            { new: true }
        )
        .populate('leader', 'firstName lastName avatar emailId')
        .populate('members', 'firstName lastName avatar emailId');

        if (!updatedTeam) {
            return res.status(400).json({
                success: false,
                message: "Unable to join: this team has reached its maximum participant limit"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Successfully joined team",
            team: updatedTeam
        });
    } catch (err) {
        console.error("Join Team Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to join team"
        });
    }
};

const leaveTeam = async (req, res) => {
    try {
        const { teamId } = req.params;
        const userId = req.user._id;

        if (!mongoose.isValidObjectId(teamId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid team ID format"
            });
        }

        const team = await Team.findById(teamId);
        if (!team) {
            return res.status(404).json({
                success: false,
                message: "Team not found"
            });
        }

        if (!team.members.some(m => m.toString() === userId.toString())) {
            return res.status(400).json({
                success: false,
                message: "You are not a member of this team"
            });
        }

        if (team.leader.toString() === userId.toString()) {
            return res.status(400).json({
                success: false,
                message: "Team leaders cannot leave directly. Please transfer leadership or disband the team."
            });
        }

        // Atomic member removal
        await Team.findByIdAndUpdate(teamId, {
            $pull: { members: userId }
        });

        return res.status(200).json({
            success: true,
            message: "Left team successfully"
        });
    } catch (err) {
        console.error("Leave Team Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to leave team"
        });
    }
};

const getTeamDetails = async (req, res) => {
    try {
        const { teamId } = req.params;
        if (!mongoose.isValidObjectId(teamId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid team ID format"
            });
        }

        const team = await Team.findById(teamId)
            .populate('members', 'firstName lastName avatar emailId')
            .populate('leader', 'firstName lastName avatar emailId')
            .lean();

        if (!team) {
            return res.status(404).json({
                success: false,
                message: "Team not found"
            });
        }

        return res.status(200).json({
            success: true,
            team
        });
    } catch (err) {
        console.error("Get Team Details Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve team details"
        });
    }
};

const getMyTeam = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const userId = req.user._id;

        if (!mongoose.isValidObjectId(hackathonId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const team = await Team.findOne({ hackathonId, members: userId })
            .populate('members', 'firstName lastName avatar emailId')
            .populate('leader', 'firstName lastName avatar emailId')
            .lean();

        // Return null data if user does not belong to any team yet
        return res.status(200).json(team);
    } catch (err) {
        console.error("Get My Team Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve user team"
        });
    }
};

// =================================================================
// 4. PROJECT SUBMISSION CONTROLLERS
// =================================================================

const submitProject = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const { projectName, projectDescription, githubLink, demoLink, videoLink, techStack } = req.body;
        const userId = req.user._id;

        if (!mongoose.isValidObjectId(hackathonId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        // Basic link and title validations
        if (!projectName || typeof projectName !== "string" || projectName.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: "Project name is required"
            });
        }

        if (!githubLink || typeof githubLink !== "string" || !githubLink.startsWith("http")) {
            return res.status(400).json({
                success: false,
                message: "A valid repository URL (e.g. GitHub/GitLab link) is required"
            });
        }

        // Verify hackathon schedule
        const hackathon = await Hackathon.findById(hackathonId).select("startTime endTime").lean();
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Hackathon not found"
            });
        }

        const now = new Date();
        if (now < new Date(hackathon.startTime)) {
            return res.status(400).json({
                success: false,
                message: "Submissions are not permitted before the hackathon has started"
            });
        }

        if (now > new Date(hackathon.endTime)) {
            return res.status(400).json({
                success: false,
                message: "Submission deadline has passed for this hackathon"
            });
        }

        // Verify user is in a registered team
        const team = await Team.findOne({ hackathonId, members: userId }).lean();
        if (!team) {
            return res.status(403).json({
                success: false,
                message: "Only confirmed team members are authorized to submit projects"
            });
        }

        // Upsert submission atomically
        const submission = await HackathonSubmission.findOneAndUpdate(
            { hackathonId, teamId: team._id },
            {
                projectName: normalizeString(projectName),
                projectDescription: projectDescription ? normalizeString(projectDescription) : "",
                githubLink: githubLink.trim(),
                demoLink: demoLink ? demoLink.trim() : undefined,
                videoLink: videoLink ? videoLink.trim() : undefined,
                techStack: Array.isArray(techStack) ? techStack.map(t => t.trim()).filter(Boolean) : [],
                updatedAt: new Date()
            },
            { upsert: true, new: true, runValidators: true }
        );

        // Invalidate leaderboard cache
        await invalidateHackathonCache(hackathonId, { includeLists: false });

        return res.status(200).json({
            success: true,
            message: "Project submitted successfully",
            submission
        });
    } catch (err) {
        console.error("Submit Project Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to submit project"
        });
    }
};

const getMySubmission = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const userId = req.user._id;

        if (!mongoose.isValidObjectId(hackathonId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const team = await Team.findOne({ hackathonId, members: userId }).lean();
        if (!team) {
            return res.status(200).json(null);
        }

        const submission = await HackathonSubmission.findOne({ hackathonId, teamId: team._id }).lean();
        return res.status(200).json(submission);
    } catch (err) {
        console.error("Get My Submission Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve submission details"
        });
    }
};

// =================================================================
// 5. JUDGING & LEADERBOARD CONTROLLERS
// =================================================================

const scoreSubmission = async (req, res) => {
    try {
        const { submissionId } = req.params;
        const { innovation, technicalComplexity, presentation, feedback } = req.body;
        const judgeId = req.user._id;

        if (!mongoose.isValidObjectId(submissionId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid submission ID format"
            });
        }

        // Validate score values (must be integer 1 to 10)
        const validateScoreVal = (val, name) => {
            const num = Number(val);
            if (!Number.isInteger(num) || num < 1 || num > 10) {
                throw new Error(`${name} score must be an integer between 1 and 10`);
            }
            return num;
        };

        const inno = validateScoreVal(innovation, "Innovation");
        const comp = validateScoreVal(technicalComplexity, "Technical Complexity");
        const pres = validateScoreVal(presentation, "Presentation");

        const submission = await HackathonSubmission.findById(submissionId);
        if (!submission) {
            return res.status(404).json({
                success: false,
                message: "Project submission not found"
            });
        }

        // Verify judge authorization
        const hackathon = await Hackathon.findById(submission.hackathonId).select("judges organizer startTime").lean();
        if (!hackathon) {
            return res.status(404).json({
                success: false,
                message: "Associated hackathon not found"
            });
        }

        const isJudge = hackathon.judges.some(j => j.toString() === judgeId.toString());
        const isOrganizerOrAdmin = hackathon.organizer.toString() === judgeId.toString() || req.user.role === "admin";

        if (!isJudge && !isOrganizerOrAdmin) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to evaluate submissions for this hackathon"
            });
        }

        // Record judge score
        const scoreEntry = {
            judgeId,
            innovation: inno,
            technicalComplexity: comp,
            presentation: pres,
            feedback: feedback ? normalizeString(feedback) : ""
        };

        const existingIndex = submission.scores.findIndex(
            s => s.judgeId.toString() === judgeId.toString()
        );

        if (existingIndex > -1) {
            submission.scores[existingIndex] = scoreEntry;
        } else {
            submission.scores.push(scoreEntry);
        }

        await submission.save();

        // Invalidate leaderboard cache
        await invalidateHackathonCache(submission.hackathonId, { includeLists: false });

        return res.status(200).json({
            success: true,
            message: "Evaluation score recorded successfully"
        });
    } catch (err) {
        console.error("Score Submission Error:", err);
        return res.status(400).json({
            success: false,
            message: err.message || "Unable to record evaluation score"
        });
    }
};

const getHackathonLeaderboard = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        if (!mongoose.isValidObjectId(hackathonId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid hackathon ID format"
            });
        }

        const cacheKey = `hackathon:leaderboard:${hackathonId}`;
        const cachedLeaderboard = await getCachedData(cacheKey);

        if (cachedLeaderboard) {
            return res.status(200).json(cachedLeaderboard);
        }

        // Query submissions and compute leaderboard
        const submissions = await HackathonSubmission.find({ hackathonId })
            .populate('teamId', 'name members leader')
            .lean();

        const leaderboard = submissions.map(sub => {
            if (!sub.scores || sub.scores.length === 0) {
                return {
                    ...sub,
                    totalScore: 0,
                    averageInnovation: 0,
                    averageComplexity: 0,
                    averagePresentation: 0,
                    judgeCount: 0
                };
            }

            const judgeCount = sub.scores.length;
            const innoSum = sub.scores.reduce((acc, curr) => acc + (curr.innovation || 0), 0);
            const compSum = sub.scores.reduce((acc, curr) => acc + (curr.technicalComplexity || 0), 0);
            const presSum = sub.scores.reduce((acc, curr) => acc + (curr.presentation || 0), 0);
            const grandTotal = innoSum + compSum + presSum;

            // Average score out of 10
            const totalScore = Number((grandTotal / (judgeCount * 3)).toFixed(2));

            return {
                ...sub,
                totalScore,
                averageInnovation: Number((innoSum / judgeCount).toFixed(2)),
                averageComplexity: Number((compSum / judgeCount).toFixed(2)),
                averagePresentation: Number((presSum / judgeCount).toFixed(2)),
                judgeCount
            };
        })
        .sort((a, b) => b.totalScore - a.totalScore)
        .map((entry, idx) => ({
            ...entry,
            rank: idx + 1
        }));

        // Cache leaderboard for 30 seconds
        await setCachedData(cacheKey, leaderboard, 30);

        return res.status(200).json(leaderboard);
    } catch (err) {
        console.error("Get Hackathon Leaderboard Error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve leaderboard standings"
        });
    }
};

module.exports = {
    createHackathon,
    updateHackathon,
    deleteHackathon,
    addJudgeToHackathon,
    getAllHackathons,
    getHackathonById,
    registerForHackathon,
    createTeam,
    joinTeam,
    leaveTeam,
    getTeamDetails,
    getMyTeam,
    submitProject,
    getMySubmission,
    scoreSubmission,
    getHackathonLeaderboard
};
