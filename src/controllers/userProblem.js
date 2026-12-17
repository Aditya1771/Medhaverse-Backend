// server/controllers/problemController.js

const Problem = require("../models/problems");
const Submission = require("../models/submission");
const User = require("../models/users");
const Contest = require("../models/contest");
const redisClient = require("../config/redis");
const invalidateProblemCache = require("../utils/problemCache");
const { submitCode, runCode } = require("./userSubmission");
const { getLanguageById, submitBatch, submitToken } = require("../utils/problemUtility");
const { buildJudgeResponse } = require("../utils/judge0Formatter");
const { validateStreak } = require("../utils/streakEngine");

// --- Fault-Tolerant In-Memory Redis Cache Helpers ---
const getCachedData = async (key) => {
  try {
    if (!redisClient || !redisClient.isOpen) return null;
    const data = await redisClient.get(key);
    return data ? JSON.parse(data) : null;
  } catch (err) {
    console.warn(`[Redis Cache Read Warning] ${key}:`, err.message);
    return null;
  }
};

const setCachedData = async (key, data, ttlSeconds = 120) => {
  try {
    if (!redisClient || !redisClient.isOpen) return;
    await redisClient.set(key, JSON.stringify(data), { EX: ttlSeconds });
  } catch (err) {
    console.warn(`[Redis Cache Write Warning] ${key}:`, err.message);
  }
};

const normalizeString = (str) => {
  if (!str) return "";
  return str
    .toString()
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map(line => line.trimEnd())
    .join("\n")
    .trim();
};

// =============================================================
// 1. CREATE PROBLEM
// =============================================================
const createProblem = async (req, res) => {
  const {
    title, description, difficulty, tags,
    visibleTestCases, hiddenTestCases, startCode,
    referenceSolution
  } = req.body;

  try {
    for (const { language, completeCode } of referenceSolution) {
      const languageId = getLanguageById(language);
      if (!languageId) {
        return res.status(400).json({ message: `Unsupported language: ${language}` });
      }

      const submissions = visibleTestCases.map((testcase) => ({
        source_code: completeCode,
        language_id: languageId,
        stdin: normalizeString(testcase.input),
        expected_output: normalizeString(testcase.output),
        cpu_time_limit: req.body.timeLimit ?? 2,
        memory_limit: (req.body.memoryLimit ?? 256) * 1024
      }));

      const submitResult = await submitBatch(submissions);
      const resultToken = submitResult.map((value) => value.token);
      const testResult = await submitToken(resultToken);

      for (const [index, test] of testResult.entries()) {
        if (test.status_id != 3) {
          return res.status(400).json({
            message: `Reference Solution failed for ${language}`,
            testCase: index + 1,
            error: test.stderr || "Wrong Answer: Output mismatch",
            output: test.stdout
          });
        }
      }
    }

    const sanitizedBody = {
      ...req.body,
      problemCreator: req.user._id,
      problemCode: req.body.problemCode?.trim().toUpperCase(),
      tags: Array.isArray(tags) ? tags.map(tag => tag.toLowerCase().trim()) : [],
      category: req.body.category || "DSA",
      companies: Array.isArray(req.body.companies) ? req.body.companies.map(c => c.trim()) : [],
      constraints: Array.isArray(req.body.constraints) ? req.body.constraints.map(c => c.trim()) : [],
      timeLimit: req.body.timeLimit || 2,
      memoryLimit: req.body.memoryLimit || 256,
      visibleTestCases: visibleTestCases.map(tc => ({
        ...tc,
        input: normalizeString(tc.input),
        output: normalizeString(tc.output)
      })),
      hiddenTestCases: hiddenTestCases.map(tc => ({
        ...tc,
        input: normalizeString(tc.input),
        output: normalizeString(tc.output)
      }))
    };

    const newProblem = await Problem.create(sanitizedBody);

    // Invalidate Redis problem catalog caches
    await invalidateProblemCache(newProblem._id);

    res.status(201).send("Problem Saved Successfully");
  } catch (err) {
    res.status(400).send("Error: " + err.message);
  }
};

// =============================================================
// 2. UPDATE PROBLEM
// =============================================================
const updateProblem = async (req, res) => {
  const { id } = req.params;
  const { referenceSolution, visibleTestCases, hiddenTestCases } = req.body;

  try {
    if (!id) return res.status(400).send("Problem Id is required");

    const DSAProblem = await Problem.findById(id);
    if (!DSAProblem) return res.status(404).send("Problem not found");

    // Validate reference solutions against visible test cases if provided
    if (Array.isArray(referenceSolution) && referenceSolution.length > 0 && Array.isArray(visibleTestCases)) {
      for (const { language, completeCode } of referenceSolution) {
        const languageId = getLanguageById(language);
        if (!languageId) {
          return res.status(400).json({ message: `Unsupported language: ${language}` });
        }

        const submissions = visibleTestCases.map((testcase) => ({
          source_code: completeCode,
          language_id: languageId,
          stdin: normalizeString(testcase.input),
          expected_output: normalizeString(testcase.output),
          cpu_time_limit: req.body.timeLimit ?? DSAProblem.timeLimit ?? 2,
          memory_limit: (req.body.memoryLimit ?? DSAProblem.memoryLimit ?? 256) * 1024
        }));

        const submitResult = await submitBatch(submissions);
        const resultToken = submitResult.map((value) => value.token);
        const testResult = await submitToken(resultToken);

        for (const test of testResult) {
          if (test.status_id != 3) {
            return res.status(400).json({
              message: `Validation Failed for ${language}`,
              details: test.stderr || "Wrong Answer"
            });
          }
        }
      }
    }

    const updatedData = {
      ...req.body,
      problemCode: req.body.problemCode?.trim().toUpperCase(),
      tags: Array.isArray(req.body.tags) ? req.body.tags.map(t => t.toLowerCase().trim()) : undefined,
      category: req.body.category || DSAProblem.category || "DSA",
      companies: Array.isArray(req.body.companies) ? req.body.companies.map(c => c.trim()) : undefined,
      constraints: Array.isArray(req.body.constraints) ? req.body.constraints.map(c => c.trim()) : undefined,
      timeLimit: req.body.timeLimit ?? DSAProblem.timeLimit ?? 2,
      memoryLimit: req.body.memoryLimit ?? DSAProblem.memoryLimit ?? 256,
      visibleTestCases: visibleTestCases ? visibleTestCases.map(tc => ({
        ...tc,
        input: normalizeString(tc.input),
        output: normalizeString(tc.output)
      })) : undefined,
      hiddenTestCases: hiddenTestCases ? hiddenTestCases.map(tc => ({
        ...tc,
        input: normalizeString(tc.input),
        output: normalizeString(tc.output)
      })) : undefined
    };

    // Remove undefined keys so we don't null-out fields that weren't sent
    Object.keys(updatedData).forEach(k => updatedData[k] === undefined && delete updatedData[k]);

    const updatedProblem = await Problem.findByIdAndUpdate(id, updatedData, {
      runValidators: true,
      new: true
    });

    // Invalidate Redis problem caches
    await invalidateProblemCache(id);

    res.status(200).send(updatedProblem);
  } catch (err) {
    res.status(400).send("Error: " + err.message);
  }
};

// =============================================================
// 3. DELETE PROBLEM
// =============================================================
const deleteProblem = async (req, res) => {
  const { id } = req.params;
  try {
    if (!id) return res.status(400).send("Problem Id is required");
    const DSAProblem = await Problem.findById(id);
    if (!DSAProblem) return res.status(404).send("Problem not found");
    
    await Problem.findByIdAndDelete(id);

    // Invalidate Redis caches
    await invalidateProblemCache(id);

    res.status(200).send("Problem Deleted Successfully");
  } catch (err) {
    res.status(400).send("Error: " + err);
  }
};

// =============================================================
// 4. GET PROBLEM BY ID (In-Memory Cache-Aside Pattern)
// =============================================================
const getProblemById = async (req, res) => {
  const { id } = req.params;
  try {
    if (!id) return res.status(400).send("Problem Id is required");

    const cacheKey = `problem:${id}`;
    const cached = await getCachedData(cacheKey);

    let problem = cached;
    if (!problem) {
      problem = await Problem.findById(id)
        .select("-hiddenTestCases")
        .lean();

      if (!problem) return res.status(404).send("Problem not found");

      // Cache problem statement in Redis for 5 minutes (300s)
      await setCachedData(cacheKey, problem, 300);
    }

    // Security check: Lock problem if part of an upcoming contest (unless requester is admin)
    if (req.user?.role !== "admin") {
      const now = new Date();
      const upcomingContests = await Contest.find({
        "problems.problemId": problem._id,
        startTime: { $gt: now }
      })
        .select("contestCreator")
        .lean();

      const hasContestNotCreatedByUser = upcomingContests.some(
        contest => String(contest.contestCreator) !== String(req.user?._id)
      );

      if (hasContestNotCreatedByUser) {
        return res.status(403).json({
          message: "This problem is locked until its contest starts"
        });
      }

      // If problem is part of an active live contest, conceal reference solutions from contestants
      const liveContest = await Contest.findOne({
        "problems.problemId": problem._id,
        startTime: { $lte: now },
        endTime: { $gte: now }
      }).select("_id");

      if (liveContest) {
        return res.status(200).send({ ...problem, referenceSolution: [] });
      }
    }

    res.status(200).send(problem);
  } catch (err) {
    res.status(400).send("Error: " + err);
  }
};

// =============================================================
// 5. GET ALL PROBLEMS (High-Throughput Cached & Indexed Catalog)
// =============================================================
const getAllProblems = async (req, res) => {
  try {
    const page = req.query.page ? Math.max(1, parseInt(req.query.page) || 1) : null;
    const limit = req.query.limit ? Math.min(100, Math.max(1, parseInt(req.query.limit) || 20)) : null;
    const difficulty = req.query.difficulty || 'all';
    const category = req.query.category || 'all';
    const tag = req.query.tag || 'all';

    const cacheKey = `problem:all:${page || 'all'}:${limit || 'all'}:${difficulty}:${category}:${tag}`;
    const cached = await getCachedData(cacheKey);

    if (cached) {
      return res.status(200).send(cached);
    }

    // Build filter query taking advantage of compound indexes
    const filter = {};
    if (difficulty !== 'all') filter.difficulty = difficulty.toLowerCase();
    if (category !== 'all') filter.category = category;
    if (tag !== 'all') filter.tags = tag.toLowerCase();

    let query = Problem.find(filter).select(
      "_id title problemCode description difficulty tags category companies " +
      "constraints timeLimit memoryLimit totalSubmissions totalAccepted acceptanceRate"
    ).lean();

    if (page && limit) {
      const skip = (page - 1) * limit;
      const [problems, total] = await Promise.all([
        query.skip(skip).limit(limit),
        Problem.countDocuments(filter)
      ]);

      const responsePayload = {
        problems,
        total,
        page,
        totalPages: Math.ceil(total / limit)
      };

      // Cache for 60 seconds
      await setCachedData(cacheKey, responsePayload, 60);
      return res.status(200).send(responsePayload);
    }

    // Unpaginated request (preserves 100% backwards compatibility for frontend arrays)
    const problems = await query;
    if (!problems || problems.length === 0) return res.status(404).send("Problem not found");

    // Cache unpaginated catalog for 60 seconds
    await setCachedData(cacheKey, problems, 60);
    res.status(200).send(problems);
  } catch (err) {
    res.status(400).send("Error: " + err);
  }
};

// =============================================================
// 6. SOLVED PROBLEMS BY USER
// =============================================================
const solvedAllProblemsbyUser = async (req, res) => {
  try {
    const userId = req.user._id || req.user;
    const result = await User.findById(userId)
      .select("problemSolved")
      .populate({
        path: "problemSolved",
        select: "_id title problemCode description difficulty tags category companies"
      })
      .lean();

    res.status(200).send(result?.problemSolved || []);
  } catch (err) {
    res.status(400).send("Error: " + err);
  }
};

// =============================================================
// 7. SUBMITTED PROBLEMS (history with projection & indexing)
// =============================================================
const submittedProblem = async (req, res) => {
  try {
    const userId = req.user._id;
    const problemId = req.params.pid;
    const ans = await Submission.find({ userId, problemId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json(ans);
  } catch (err) {
    console.error(err);
    return res.status(500).send("Internal Server Error");
  }
};

// =============================================================
// 8. DAILY CHALLENGE (Rotates Daily From Real Problem Catalog)
// =============================================================
const DIFFICULTY_XP = { easy: 1, medium: 2, hard: 4 };

const getDailyScheduleInfo = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const dateKey = `${year}-${month}-${day}`;
  const nextMidnight = new Date(year, now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const ttlSeconds = Math.max(60, Math.floor((nextMidnight.getTime() - now.getTime()) / 1000));
  const dayNumber = Math.floor(Date.UTC(year, now.getMonth(), now.getDate()) / 86400000);
  return { now, dateKey, nextResetAt: nextMidnight.toISOString(), ttlSeconds, dayNumber };
};

const resolveDailyChallengeData = async (reqUser) => {
  const { now, dateKey, nextResetAt, ttlSeconds, dayNumber } = getDailyScheduleInfo();
  const isAdmin = reqUser?.role === "admin";
  const cacheKey = `dailyChallenge:${isAdmin ? "admin" : "public"}:${dateKey}`;

  let selectedProblem = await getCachedData(cacheKey);

  if (!selectedProblem) {
    let lockedProblemIds = [];
    if (!isAdmin) {
      const upcomingContests = await Contest.find({ startTime: { $gt: now } })
        .select("problems.problemId contestCreator")
        .lean();

      const uid = reqUser?._id?.toString();
      lockedProblemIds = upcomingContests
        .filter((c) => !uid || String(c.contestCreator) !== uid)
        .flatMap((c) => (c.problems || []).map((p) => p.problemId))
        .filter(Boolean);
    }

    const queryFilter = lockedProblemIds.length > 0 ? { _id: { $nin: lockedProblemIds } } : {};
    const eligibleProblems = await Problem.find(queryFilter)
      .select("_id title problemCode difficulty tags category companies totalSubmissions totalAccepted acceptanceRate createdAt")
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    if (eligibleProblems.length > 0) {
      const idx = ((dayNumber % eligibleProblems.length) + eligibleProblems.length) % eligibleProblems.length;
      selectedProblem = eligibleProblems[idx];
      await setCachedData(cacheKey, selectedProblem, ttlSeconds);
    }
  }

  const solvedSet = new Set(
    (Array.isArray(reqUser?.problemSolved) ? reqUser.problemSolved : []).map((id) => id.toString())
  );

  return {
    dateKey,
    nextResetAt,
    problem: selectedProblem || null,
    isSolved: selectedProblem ? solvedSet.has(selectedProblem._id.toString()) : false,
    pointsReward: selectedProblem ? (DIFFICULTY_XP[selectedProblem.difficulty?.toLowerCase()] || 1) : 0
  };
};

const getDailyChallenge = async (req, res) => {
  try {
    const daily = await resolveDailyChallengeData(req.user);
    return res.status(200).json(daily);
  } catch (err) {
    console.error("[getDailyChallenge Error]:", err);
    return res.status(500).json({ message: "Failed to load daily challenge" });
  }
};

// =============================================================
// 9. HOME DASHBOARD SUMMARY (100% Real Database Metrics)
// =============================================================
const TRACK_COLORS = [
  "from-cyan-500 to-blue-500",
  "from-indigo-500 to-purple-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-orange-500"
];

const formatTagTitle = (tag) =>
  String(tag || "")
    .trim()
    .split(/[\s-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

const getHomeDashboard = async (req, res) => {
  try {
    const userId = req.user?._id;
    const now = new Date();

    // Keep user streak consistent if a day was missed
    if (req.user && validateStreak(req.user)) {
      await req.user.save({ validateModifiedOnly: true }).catch(() => {});
    }

    const solvedSet = new Set(
      (Array.isArray(req.user?.problemSolved) ? req.user.problemSolved : []).map((id) => id.toString())
    );

    const [dailyChallenge, allProblems, recentSubmissions, totalUsers] = await Promise.all([
      resolveDailyChallengeData(req.user),
      Problem.find({})
        .select("_id title problemCode difficulty tags category totalSubmissions totalAccepted")
        .sort({ createdAt: 1 })
        .lean(),
      userId
        ? Submission.find({ userId })
            .select("problemId language status runtime memory testCasesPassed testCasesTotal createdAt")
            .populate({ path: "problemId", select: "_id title problemCode difficulty" })
            .sort({ createdAt: -1 })
            .limit(4)
            .lean()
        : Promise.resolve([]),
      User.countDocuments({})
    ]);

    // Build real topic tracks from database problems
    const topicBucket = new Map();
    const difficultyBreakdown = {
      easy: { total: 0, solved: 0 },
      medium: { total: 0, solved: 0 },
      hard: { total: 0, solved: 0 }
    };

    for (const p of allProblems) {
      const pid = p._id.toString();
      const isSolved = solvedSet.has(pid);
      const diff = p.difficulty?.toLowerCase();
      if (difficultyBreakdown[diff]) {
        difficultyBreakdown[diff].total += 1;
        if (isSolved) difficultyBreakdown[diff].solved += 1;
      }

      const tags = Array.isArray(p.tags) ? p.tags : [];
      for (const rawTag of tags) {
        const key = String(rawTag || "").trim().toLowerCase();
        if (!key) continue;
        if (!topicBucket.has(key)) {
          topicBucket.set(key, {
            tag: key,
            title: formatTagTitle(key),
            total: 0,
            solved: 0,
            nextProblemId: null,
            firstProblemId: p._id
          });
        }
        const entry = topicBucket.get(key);
        entry.total += 1;
        if (isSolved) {
          entry.solved += 1;
        } else if (!entry.nextProblemId) {
          entry.nextProblemId = p._id;
        }
      }
    }

    const practiceTracks = Array.from(topicBucket.values())
      .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title))
      .slice(0, 4)
      .map((track, idx) => ({
        tag: track.tag,
        title: track.title,
        solved: track.solved,
        total: track.total,
        nextProblemId: track.nextProblemId || track.firstProblemId,
        color: TRACK_COLORS[idx % TRACK_COLORS.length]
      }));

    const formattedRecent = recentSubmissions
      .filter((s) => s.problemId)
      .map((s) => ({
        _id: s._id,
        problemId: s.problemId._id,
        problemCode: s.problemId.problemCode,
        title: s.problemId.title,
        difficulty: s.problemId.difficulty,
        language: s.language,
        status: s.status,
        runtime: s.runtime,
        testCasesPassed: s.testCasesPassed,
        testCasesTotal: s.testCasesTotal,
        createdAt: s.createdAt
      }));

    return res.status(200).json({
      serverTime: now.toISOString(),
      dailyChallenge,
      userStats: {
        currentStreak: req.user?.currentStreak || 0,
        longestStreak: req.user?.longestStreak || 0,
        totalPoints: req.user?.totalPoints || 0,
        solvedCount: solvedSet.size,
        badgesCount: Array.isArray(req.user?.badges) ? req.user.badges.length : 0,
        contestRating: req.user?.contestRating || 1200
      },
      platformStats: {
        totalProblems: allProblems.length,
        totalUsers,
        difficultyBreakdown
      },
      practiceTracks,
      recentSubmissions: formattedRecent
    });
  } catch (err) {
    console.error("[getHomeDashboard Error]:", err);
    return res.status(500).json({ message: "Failed to load home dashboard" });
  }
};

module.exports = {
  submitCode,
  runCode,
  createProblem,
  updateProblem,
  deleteProblem,
  getProblemById,
  getAllProblems,
  solvedAllProblemsbyUser,
  submittedProblem,
  getDailyChallenge,
  getHomeDashboard
};
