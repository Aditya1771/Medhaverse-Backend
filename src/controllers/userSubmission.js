const mongoose = require("mongoose");
const Problem = require("../models/problems");
const Submission = require("../models/submission");
const User = require("../models/users");
const Contest = require("../models/contest");
const invalidateContestCache = require("../utils/contestCache");
const redisClient = require("../config/redis");
const invalidateProblemCache = require("../utils/problemCache");
const {getLanguageById, submitBatch, submitToken} = require("../utils/problemUtility");
const { checkAndAwardBadges } = require("../utils/badgeEngine");
const { updateStreak } = require("../utils/streakEngine");
const { buildJudgeResponse } = require("../utils/judge0Formatter");

const normalizeString = (str) => {
    if (!str) return "";
    return str.toString().replace(/\r\n/g, "\n").replace(/\r/g, "\n").split('\n').map(line => line.trimEnd()).join('\n').trim();                
};

const DIFFICULTY_POINTS = { "easy": 1, "medium": 2, "hard": 4 };

const submitCode = async (req, res) => {
    let submittedResult = null;
    let contestId;

    try {
        const userId = req.user?._id;
        const problemId = req.params.id;
        const { code, language, contestId: requestedContestId } = req.body;
        contestId = requestedContestId;

        if (!userId) {
            return res.status(401).json({
                message: "Please login first"
            });
        }

        if (!mongoose.Types.ObjectId.isValid(problemId)) {
            return res.status(400).json({
                message: "Invalid problem ID"
            });
        }

        if (!code || typeof code !== "string" || code.trim().length === 0 || !language) {
            return res.status(400).json({
                message: "Code cannot be empty and language is required"
            });
        }

        if (code.length > 50000) {
            return res.status(400).json({
                message: "Code length exceeds maximum allowed limit (50,000 characters)"
            });
        }

        if (contestId && !mongoose.Types.ObjectId.isValid(contestId)) {
            return res.status(400).json({
                message: "Invalid contest ID"
            });
        }

        const normalizedLanguage = language.trim().toLowerCase();
        const languageId = getLanguageById(normalizedLanguage);

        if (!languageId) {
            return res.status(400).json({
                message: "Invalid language"
            });
        }

        const problem = await Problem.findById(problemId);
        if (!problem) {
            return res.status(404).json({
                message: "Problem not found"
            });
        }

        if (
            !Array.isArray(problem.hiddenTestCases) ||
            problem.hiddenTestCases.length === 0
        ) {
            return res.status(400).json({
                message: "No hidden test cases available"
            });
        }

        // --- CONTEST VALIDATION ---
        let pointsAwardedAtSubmission = 0;

        if (contestId) {
            const contest = await Contest.findById(contestId)
                .select("startTime endTime participants problems isPrivate");

            if (!contest) {
                return res.status(404).json({
                    message: "Contest not found"
                });
            }

            const now = new Date();

            if (now < contest.startTime) {
                return res.status(400).json({
                    message: "Contest has not started yet"
                });
            }

            if (now >= contest.endTime) {
                return res.status(400).json({
                    message: "Contest deadline has passed. Submissions are closed"
                });
            }

            const isParticipant = contest.participants.some(
                p => p.toString() === userId.toString()
            );

            if (!isParticipant) {
                return res.status(403).json({
                    message: "You must register for this contest before submitting code"
                });
            }

            const contestProblem = contest.problems.find(
                p => p.problemId.toString() === problemId.toString()
            );

            if (!contestProblem) {
                return res.status(400).json({
                    message: "This problem does not belong to this contest"
                });
            }

            pointsAwardedAtSubmission = Math.max(0, Math.round(Number(contestProblem.points) || 0));
        } else {
            pointsAwardedAtSubmission = DIFFICULTY_POINTS[problem.difficulty] || 0;
        }

        // Create initial submission record
        submittedResult = await Submission.create({
            userId,
            problemId,
            contestId: contestId || null,
            code,
            language: normalizedLanguage,
            status: 'pending',
            testCasesTotal: problem.hiddenTestCases.length
        });

        // Judge0 logic
        const submissions = problem.hiddenTestCases.map((testcase) => ({
            source_code: code,
            language_id: languageId,
            stdin: normalizeString(testcase.input),
            expected_output: normalizeString(testcase.output),
            cpu_time_limit: problem.timeLimit ?? 2,
            memory_limit: (problem.memoryLimit ?? 256) * 1024
        }));

        const submitResult = await submitBatch(submissions);
        const resultToken = submitResult.map((value) => value.token);
        const testResult = await submitToken(resultToken);

        const judge = buildJudgeResponse(testResult, problem.hiddenTestCases, {
            showExpected: false,
            showInput: false
        });
        const submissionStatusMap = {
            accepted: 'accepted',
            wrong: 'wrong',
            compile_error: 'error',
            time_limit_exceeded: 'time limit exceeded',
            internal_error: 'error',
            exec_format_error: 'error'
        };
        let status = submissionStatusMap[judge.overallStatus]
            || (judge.overallStatus.startsWith('runtime') ? 'error' : 'wrong');

        const persistedCases = judge.cases.map(testCase => ({
            index: testCase.index,
            status: (testCase.status || '').slice(0, 100),
            statusId: testCase.statusId,
            passed: Boolean(testCase.passed),
            runtime: Number.isFinite(testCase.runtime) ? Math.max(0, testCase.runtime) : 0,
            memory: Number.isFinite(testCase.memory) ? Math.max(0, testCase.memory) : 0,
            stderr: (testCase.stderr || '').slice(0, 2000),
            stdout: (testCase.stdout || '').slice(0, 2000)
        }));

        const rawErrorMessage = judge.compileError?.stderr
            || judge.firstFailure?.stderr
            || judge.firstFailure?.message
            || '';

        submittedResult.status = status;
        submittedResult.testCasesPassed = Number.isInteger(judge.passedCount) ? judge.passedCount : 0;
        submittedResult.testCasesTotal = Number.isInteger(judge.total) ? judge.total : problem.hiddenTestCases.length;
        submittedResult.errorMessage = String(rawErrorMessage).slice(0, 4900);
        submittedResult.runtime = Number.isFinite(judge.runtimeMs) ? Math.max(0, judge.runtimeMs) : 0;
        submittedResult.memory = Number.isFinite(judge.memoryKb) ? Math.max(0, judge.memoryKb) : 0;
        submittedResult.caseResults = persistedCases;
        submittedResult.compileError = judge.compileError ? {
            message: String(judge.compileError.message || '').slice(0, 4900),
            stderr: String(judge.compileError.stderr || '').slice(0, 4900)
        } : null;
        submittedResult.firstFailure = judge.firstFailure ? {
            index: judge.firstFailure.index,
            status: judge.firstFailure.status,
            statusLabel: judge.firstFailure.statusLabel,
            message: String(judge.firstFailure.message || '').slice(0, 4900),
            stderr: String(judge.firstFailure.stderr || '').slice(0, 4900)
        } : null;

        // --- RANKING LOGIC ---
        let pointsEarned = 0;
        let newBadges = []; 
        let streakNotification = null;

        if (status === 'accepted') {
            streakNotification = await updateStreak(req.user);

            if (!Array.isArray(req.user.problemSolved)) {
                req.user.problemSolved = [];
            }

            // Check if solved before (using string comparison for safety)
            const alreadySolved = req.user.problemSolved.some(
                id => id && id.toString() === problemId.toString()
            );

            if (contestId) {
                // CASE: Contest Mode
                submittedResult.pointsAwarded = pointsAwardedAtSubmission;

                // Even in contest, add to solved list if it's their first time
                if (!alreadySolved) {
                    req.user.problemSolved.push(problemId);
                }
            } else {
                // CASE: Practice Mode
                if (!alreadySolved) {
                    pointsEarned = pointsAwardedAtSubmission;
                    submittedResult.pointsAwarded = pointsEarned;
                    req.user.problemSolved.push(problemId);
                    req.user.totalPoints = (req.user.totalPoints || 0) + pointsEarned;
                    
                    newBadges = await checkAndAwardBadges(req.user, Problem);
                } else {
                    submittedResult.pointsAwarded = 0;
                }
            }
            await req.user.save({ validateModifiedOnly: true });
        }
         // Save the submission record
        await submittedResult.save();

        // Non-blocking update of problem analytics (totalSubmissions, totalAccepted, acceptanceRate)
        try {
            Problem.findByIdAndUpdate(
                problemId,
                [
                    {
                        $set: {
                            totalSubmissions: { $add: [{ $ifNull: ["$totalSubmissions", 0] }, 1] },
                            totalAccepted: { $add: [{ $ifNull: ["$totalAccepted", 0] }, status === 'accepted' ? 1 : 0] },
                            acceptanceRate: {
                                $cond: [
                                    { $gt: [{ $add: [{ $ifNull: ["$totalSubmissions", 0] }, 1] }, 0] },
                                    {
                                        $round: [
                                            {
                                                $multiply: [
                                                    {
                                                        $divide: [
                                                            { $add: [{ $ifNull: ["$totalAccepted", 0] }, status === 'accepted' ? 1 : 0] },
                                                            { $add: [{ $ifNull: ["$totalSubmissions", 0] }, 1] }
                                                        ]
                                                    },
                                                    100
                                                ]
                                            },
                                            2
                                        ]
                                    },
                                    0
                                ]
                            }
                        }
                    }
                ],
                { updatePipeline: true }
            ).catch(err => console.warn("[Problem Analytics Update Warning]:", err.message));
        } catch (analyticsErr) {
            console.warn("[Problem Analytics Sync Warning]:", analyticsErr.message);
        }

        // Invalidate Redis problem caches so analytics stay fresh
        invalidateProblemCache(problemId).catch(() => {});

        // Invalidate global leaderboard cache if points were earned
        if (pointsEarned > 0 && redisClient && redisClient.isOpen) {
            redisClient.del("leaderboard:global").catch(() => {});
        }

        // Invalidate contest caches after every saved submission.
        if (contestId) {
            await invalidateContestCache(contestId, { includeLists: false });
        }

        res.status(201).json({
            accepted: status === 'accepted',
            totalTestCases: submittedResult.testCasesTotal,
            passedTestCases: submittedResult.testCasesPassed,
            pointsEarned: contestId ? 0 : pointsEarned, 
            isContest: !!contestId,
            newBadges,
            notification: streakNotification,
            runtime: judge.runtimeMs,
            memory: judge.memoryKb,
            status,
            message: judge.userMessage,
            compileError: judge.compileError,
            firstFailure: judge.firstFailure ? {
                index: judge.firstFailure.index,
                status: judge.firstFailure.status,
                statusLabel: judge.firstFailure.statusLabel,
                message: judge.firstFailure.message,
                stderr: judge.firstFailure.stderr
            } : null,
            cases: judge.cases.map(testCase => ({ ...testCase, input: undefined }))
        });

    } catch (err) {
        console.error("Submit Code Error:", err);

        if (submittedResult?._id) {
            try {
                await Submission.updateOne(
                    {
                        _id: submittedResult._id,
                        status: "pending"
                    },
                    {
                        $set: {
                            status: "error",
                            errorMessage: "Execution failed: " + err.message
                        }
                    }
                );
            } catch (updateError) {
                console.error(
                    "Failed to update submission status:",
                    updateError
                );
            }

            if (contestId) {
                await invalidateContestCache(contestId, { includeLists: false });
            }
        }

        return res.status(500).json({
            success: false,
            message: "Unable to process submission",
            error: err.message
        });
    }
};

const runCode = async (req, res) => {
    try {
        const userId = req.user?._id;
        const problemId = req.params.id;
        const { code, language, customInput } = req.body;

        if (!userId) {
            return res.status(401).json({
                message: "Please login first"
            });
        }

        if (!mongoose.Types.ObjectId.isValid(problemId)) {
            return res.status(400).json({
                message: "Invalid problem ID"
            });
        }

        if (!code || typeof code !== "string" || code.trim().length === 0 || !language) {
            return res.status(400).json({
                message: "Code cannot be empty and language is required"
            });
        }

        if (code.length > 50000) {
            return res.status(400).json({
                message: "Code length exceeds maximum allowed limit (50,000 characters)"
            });
        }

        if (customInput !== undefined && typeof customInput === "string" && customInput.length > 20000) {
            return res.status(400).json({
                message: "Custom input cannot exceed 20,000 characters"
            });
        }

        const problem = await Problem.findById(problemId);

        if (!problem) {
            return res.status(404).json({
                message: "Problem not found"
            });
        }

        const normalizedLanguage = language.trim().toLowerCase();
        const languageId = getLanguageById(normalizedLanguage);

        if (!languageId) {
            return res.status(400).json({
                message: "Invalid language"
            });
        }

        if (customInput !== undefined) {
            const customSubmission = await submitBatch([{
                source_code: code,
                language_id: languageId,
                stdin: normalizeString(customInput),
                cpu_time_limit: problem.timeLimit ?? 2,
                memory_limit: (problem.memoryLimit ?? 256) * 1024
            }]);
            const [result] = await submitToken(customSubmission.map(value => value.token));
            const judge = buildJudgeResponse([result], [{ input: customInput }], {
                showInput: true,
                showExpected: false
            });
            return res.status(200).json({ custom: true, ...judge.cases[0] });
        }

        if (
            !Array.isArray(problem.visibleTestCases) ||
            problem.visibleTestCases.length === 0
        ) {
            return res.status(400).json({
                message: "No visible test cases available"
            });
        }

        const submissions = problem.visibleTestCases.map((testcase) => ({
            source_code: code,
            language_id: languageId,
            stdin: normalizeString(testcase.input),
            expected_output: normalizeString(testcase.output),
            cpu_time_limit: problem.timeLimit ?? 2,
            memory_limit: (problem.memoryLimit ?? 256) * 1024
        }));

        const submitResult = await submitBatch(submissions);
        const resultToken = submitResult.map((value) => value.token);
        const testResult = await submitToken(resultToken);
        const judge = buildJudgeResponse(testResult, problem.visibleTestCases, {
            showExpected: true
        });

        return res.status(200).json({
            ...judge,
            cases: judge.cases,
            testCases: judge.cases,
            userMessage: judge.overallStatus === "accepted"
                ? `All ${judge.total} visible test cases passed.`
                : judge.userMessage
        });
    } catch (err) {
        console.error("[runCode]", err);
        return res.status(500).json({
            error: "Internal server error",
            message: err.message
        });
    }
};

module.exports = { submitCode,runCode};
//     language_id: 54,
//     stdin: '2 3',
//     expected_output: '5',
//     stdout: '5',
//     status_id: 3,
//     created_at: '2025-05-12T16:47:37.239Z',
//     finished_at: '2025-05-12T16:47:37.695Z',
//     time: '0.002',
//     memory: 904,
//     stderr: null,
//     token: '611405fa-4f31-44a6-99c8-6f407bc14e73',


// User.findByIdUpdate({
// })

//const user =  User.findById(id)
// user.firstName = "Mohit";
// await user.save();