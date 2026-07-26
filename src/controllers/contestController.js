const mongoose = require("mongoose");
const Contest = require("../models/contest");
const Problem = require("../models/problems");
const User = require("../models/users");
const Submission = require("../models/submission");

// Helper from your problem controller to maintain consistency
const normalizeString = (str) => {
    if (!str) return "";
    return str.toString().replace(/\r\n/g, "\n").replace(/\r/g, "\n")
        .split('\n').map(line => line.trimEnd()).join('\n').trim();
};

const createContest = async (req, res) => {
    try {
        const { title, description, startTime, endTime, isPrivate, password, problems } = req.body;
        const contest = await Contest.create({
            title, description, startTime, endTime, isPrivate, password,
            contestCreator: req.user._id,
            problems: problems || []
        });
        res.status(201).json(contest);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const updateContest = async (req, res) => {
    try {
        const updatedContest = await Contest.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
        if (!updatedContest) return res.status(404).send("Contest not found");
        res.status(200).json(updatedContest);
    } catch (err) { res.status(400).send("Error: " + err.message); }
};

const deleteContest = async (req, res) => {
    try {
        const contest = await Contest.findOneAndDelete({ _id: req.params.id });
        if (!contest) return res.status(404).send("Contest not found");
        res.status(200).send("Contest Deleted Successfully");
    } catch (err) { res.status(400).send("Error: " + err); }
};

const addProblemToContest = async (req, res) => {
    try {
        const { problemId, points } = req.body;
        const contest = await Contest.findById(req.params.id);
        if (!contest) return res.status(404).send("Contest not found");

        contest.problems.push({ problemId, points: points || 100 });
        await contest.save();
        res.status(200).json(contest);
    } catch (err) { res.status(400).send("Error: " + err); }
};

const removeProblemFromContest = async (req, res) => {
    try {
        const { problemId } = req.body;
        const contestId = req.params.id;

        // 1. Validate if Contest exists
        const contest = await Contest.findById(contestId);
        if (!contest) {
            return res.status(404).send("Error: Contest not found");
        }

        // 2. Check if the problem actually exists in this contest's problem set
        // We use .toString() because problemId in DB is an ObjectId 
        const problemExists = contest.problems.some(
            (p) => p.problemId.toString() === problemId
        );

        if (!problemExists) {
            return res.status(400).send("Error: This problem is not part of the selected contest");
        }

        // 3. If both validations pass, remove the problem
        await Contest.findByIdAndUpdate(contestId, {
            $pull: { problems: { problemId: problemId } }
        });

        res.status(200).send("Problem removed from contest successfully");
    } catch (err) { 
        // Handles invalid ObjectId format errors and other database issues
        res.status(400).send("Error: " + err.message); 
    }
};
const getAllContests = async (req, res) => {
    try {
        const contests = await Contest.find({}).sort({ startTime: -1 });
        res.status(200).json(contests);
    } catch (err) { res.status(400).send("Error: " + err); }
};

const getContestById = async (req, res) => {
    try {
        const contest = await Contest.findById(req.params.id).populate({
            path: 'problems.problemId',
            // SECURITY: Never send hidden test cases or reference solutions to the user
            select: '_id title description difficulty tags visibleTestCases startCode'
        });
        if (!contest) return res.status(404).send("Contest not found");
        res.status(200).json(contest);
    } catch (err) { res.status(400).send("Error: " + err); }
};

const registerForContest = async (req, res) => {
    try {
        const contest = await Contest.findById(req.params.id);
        if (!contest) return res.status(404).send("Contest not found");
        
        if (contest.participants.includes(req.user._id)) return res.status(400).send("Already registered");
        
        contest.participants.push(req.user._id);
        await contest.save();
        res.status(200).send("Registered Successfully");
    } catch (err) { res.status(400).send("Error: " + err); }
};

const getRegisteredContests = async (req, res) => {
    try {
        const contests = await Contest.find({ participants: req.user._id });
        res.status(200).json(contests);
    } catch (err) { res.status(400).send("Error: " + err); }
};


// 1. Get Contest Leaderboard (Standings)
const getContestLeaderboard = async (req, res) => {
    try {
        const { id } = req.params;
        const contest = await Contest.findById(id);
        
        if (!contest) return res.status(404).send("Contest not found");

        // NEW: Check if contest has ended
        const now = new Date();
        if (now < contest.endTime) {
            return res.status(403).json({ 
                message: "Leaderboard is hidden until the contest ends.",
                revealTime: contest.endTime 
            });
        }

        const leaderboard = await Submission.aggregate([
            { 
                $match: { 
                    contestId: new mongoose.Types.ObjectId(id), 
                    status: 'accepted' 
                } 
            },
            {
                $group: {
                    _id: "$userId",
                    totalPoints: { $sum: "$pointsAwarded" },
                    lastSubmission: { $max: "$createdAt" }
                }
            },
            { $sort: { totalPoints: -1, lastSubmission: 1 } },
            {
                $lookup: {
                    from: "users", 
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
                    "userDetails.firstName": 1,
                    "userDetails.lastName": 1,
                    "userDetails.profilePicture": 1
                }
            }
        ]);

        res.status(200).json(leaderboard);
    } catch (err) { 
        res.status(400).send("Error: " + err.message); 
    }
};

// 2. Get My Submissions for a specific Contest
const getMyContestSubmissions = async (req, res) => {
    try {
        const { id } = req.params; // contestId
        const userId = req.user._id;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).send("Invalid Contest ID format");
        }

        const submissions = await Submission.find({ userId, contestId: id })
            .populate('problemId', 'title') // Populate problem title
            .sort({ createdAt: -1 });
            
        res.status(200).json(submissions);
    } catch (err) { 
        res.status(400).send("Error fetching submissions: " + err.message); 
    }
};

module.exports = {
    createContest, updateContest, deleteContest, getAllContests,
    getContestById, addProblemToContest, removeProblemFromContest,
    registerForContest, getRegisteredContests, getContestLeaderboard, getMyContestSubmissions
};