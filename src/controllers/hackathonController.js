const mongoose = require("mongoose");
const Hackathon = require("../models/hackathon");
const Team = require("../models/hackteam");
const HackathonSubmission = require("../models/hacksubmission");
const User = require("../models/users");
const crypto = require("crypto");
const slugify = require("slugify");

// Helper to keep consistency with your other controllers
const normalizeString = (str) => {
    if (!str) return "";
    return str.toString().replace(/\r\n/g, "\n").replace(/\r/g, "\n")
        .split('\n').map(line => line.trimEnd()).join('\n').trim();
};

// --- ADMIN / ORGANIZER CONTROLLERS ---

const createHackathon = async (req, res) => {
    try {
        const { title, description, startTime, endTime, registrationDeadline, tracks, minTeamSize, maxTeamSize,judges } = req.body;

        // Generate unique slug from title
        const slug = slugify(title, { lower: true, strict: true }) + "-" + crypto.randomBytes(2).toString('hex');

        const hackathon = await Hackathon.create({
            title: normalizeString(title),
            slug,
            description,
            startTime,
            endTime,
            registrationDeadline,
            tracks: tracks || [],
            minTeamSize: minTeamSize || 1,
            maxTeamSize: maxTeamSize || 4,
            organizer: req.user._id,
            judges: judges || []
        });

        res.status(201).json(hackathon);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const updateHackathon = async (req, res) => {
    try {
        const updatedHackathon = await Hackathon.findByIdAndUpdate(
            req.params.id, 
            req.body, 
            { new: true, runValidators: true }
        );
        if (!updatedHackathon) return res.status(404).send("Hackathon not found");
        res.status(200).json(updatedHackathon);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const deleteHackathon = async (req, res) => {
    try {
        const hackathon = await Hackathon.findOneAndDelete({ _id: req.params.id });
        if (!hackathon) return res.status(404).send("Hackathon not found");
        
        await Team.deleteMany({ hackathonId: req.params.id });
        await HackathonSubmission.deleteMany({ hackathonId: req.params.id });

        res.status(200).send("Hackathon and all associated data deleted");
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const addJudgeToHackathon = async (req, res) => {
    try {
        const { judgeId } = req.body;
        const hackathon = await Hackathon.findById(req.params.id);
        if (!hackathon) return res.status(404).send("Hackathon not found");

        if (hackathon.judges.includes(judgeId)) return res.status(400).send("User is already a judge");
        
        hackathon.judges.push(judgeId);
        await hackathon.save();
        res.status(200).send("Judge added successfully");
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

// --- PUBLIC / REGISTRATION CONTROLLERS ---

const getAllHackathons = async (req, res) => {
    try {
        const hackathons = await Hackathon.find({})
            .populate('judges', 'firstName lastName emailId avatar') 
            .sort({ startTime: -1 });
        res.status(200).json(hackathons);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const getHackathonById = async (req, res) => {
    try {
        const hackathon = await Hackathon.findById(req.params.id)
            .populate('organizer', 'firstName lastName avatar')
            .populate('judges', 'firstName lastName avatar');
        if (!hackathon) return res.status(404).send("Hackathon not found");
        res.status(200).json(hackathon);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const registerForHackathon = async (req, res) => {
    try {
        const hackathon = await Hackathon.findById(req.params.id);
        if (!hackathon) return res.status(404).send("Hackathon not found");

        if (new Date() > hackathon.registrationDeadline) return res.status(400).send("Registration period has ended");

        if (hackathon.participants.includes(req.user._id)) return res.status(400).send("Already registered");

        hackathon.participants.push(req.user._id);
        await hackathon.save();
        res.status(200).send("Successfully registered");
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

// --- TEAM MANAGEMENT ---

const createTeam = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const { teamName } = req.body;

        const existingTeam = await Team.findOne({ hackathonId, members: req.user._id });
        if (existingTeam) return res.status(400).send("You are already in a team for this hackathon");

        const inviteCode = crypto.randomBytes(3).toString('hex').toUpperCase();

        const team = await Team.create({
            name: normalizeString(teamName),
            hackathonId,
            leader: req.user._id,
            members: [req.user._id],
            inviteCode
        });

        res.status(201).json(team);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const joinTeam = async (req, res) => {
    try {
        const { inviteCode } = req.body;
        const team = await Team.findOne({ inviteCode });
        if (!team) return res.status(404).send("Invalid invite code");

        const hackathon = await Hackathon.findById(team.hackathonId);
        if (team.members.length >= hackathon.maxTeamSize) return res.status(400).send("Team is full");
        if (team.members.includes(req.user._id)) return res.status(400).send("Already in this team");

        team.members.push(req.user._id);
        await team.save();
        res.status(200).json(team);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const leaveTeam = async (req, res) => {
    try {
        const { teamId } = req.params;
        const team = await Team.findById(teamId);
        if (!team) return res.status(404).send("Team not found");

        if (team.leader.toString() === req.user._id.toString()) {
            return res.status(400).send("Leaders cannot leave. Disband the team or transfer leadership first.");
        }

        team.members = team.members.filter(m => m.toString() !== req.user._id.toString());
        await team.save();
        res.status(200).send("Left team successfully");
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const getTeamDetails = async (req, res) => {
    try {
        const team = await Team.findById(req.params.teamId)
            .populate('members', 'firstName lastName avatar')
            .populate('leader', 'firstName lastName avatar');
        if (!team) return res.status(404).send("Team not found");
        res.status(200).json(team);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

// Add this to your hackathonController.js
const getMyTeam = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const team = await Team.findOne({ hackathonId, members: req.user._id })
            .populate('members', 'firstName lastName avatar')
            .populate('leader', 'firstName lastName avatar');
        
        if (!team) return res.status(200).json(null); // Return null instead of error so frontend knows "no team yet"
        res.status(200).json(team);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

// Update module.exports to include getMyTeam
// --- SUBMISSION ---

const submitProject = async (req, res) => {
    try {
        const { hackathonId } = req.params;
        const { projectName, projectDescription, githubLink, demoLink, techStack } = req.body;

        const team = await Team.findOne({ hackathonId, members: req.user._id });
        if (!team) return res.status(403).send("Only team members can submit");

        const submission = await HackathonSubmission.findOneAndUpdate(
            { hackathonId, teamId: team._id },
            { projectName, projectDescription, githubLink, demoLink, techStack, submittedAt: new Date() },
            { upsert: true, new: true }
        );

        res.status(200).json(submission);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const getMySubmission = async (req, res) => {
    try {
        const team = await Team.findOne({ hackathonId: req.params.hackathonId, members: req.user._id });
        if (!team) return res.status(404).send("Team not found for this hackathon");

        const submission = await HackathonSubmission.findOne({ teamId: team._id });
        res.status(200).json(submission);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

// --- JUDGING & LEADERBOARD ---

const scoreSubmission = async (req, res) => {
    try {
        const { innovation, technicalComplexity, presentation, feedback } = req.body;
        const submission = await HackathonSubmission.findById(req.params.submissionId);
        if (!submission) return res.status(404).send("Submission not found");

        const scoreEntry = { judgeId: req.user._id, innovation, technicalComplexity, presentation, feedback };
        const existingIndex = submission.scores.findIndex(s => s.judgeId.toString() === req.user._id.toString());
        
        if (existingIndex > -1) submission.scores[existingIndex] = scoreEntry;
        else submission.scores.push(scoreEntry);

        await submission.save();
        res.status(200).send("Score submitted");
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const getHackathonLeaderboard = async (req, res) => {
    try {
        const submissions = await HackathonSubmission.find({ hackathonId: req.params.hackathonId })
            .populate('teamId', 'name')
            .lean();

        const leaderboard = submissions.map(sub => {
            if (sub.scores.length === 0) return { ...sub, totalScore: 0 };
            const sum = sub.scores.reduce((acc, curr) => acc + (curr.innovation + curr.technicalComplexity + curr.presentation), 0);
            return { ...sub, totalScore: (sum / (sub.scores.length * 3)).toFixed(2) };
        }).sort((a, b) => b.totalScore - a.totalScore);

        res.status(200).json(leaderboard);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

module.exports = {
    createHackathon, updateHackathon, deleteHackathon, addJudgeToHackathon,
    getAllHackathons, getHackathonById, registerForHackathon,
    createTeam, joinTeam, leaveTeam, getTeamDetails,
    submitProject, getMySubmission,
    scoreSubmission, getHackathonLeaderboard,getMyTeam
};