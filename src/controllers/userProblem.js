const Problem = require("../models/problems");
const Submission = require("../models/submission");
const User = require("../models/users");
const { getLanguageById, submitBatch, submitToken } = require("../utils/problemUtility");
const Contest = require("../models/contest");

// --- NEW IMPORTS FOR NEURAL CORE FEATURES ---
const { checkAndAwardBadges } = require("../utils/badgeEngine");
const { updateStreak } = require("../utils/streakEngine");

// Points Mapping
const DIFFICULTY_POINTS = {
    "easy": 1,
    "medium": 2,
    "hard": 4
};

// --- YOUR HELPER AT THE TOP ---
const normalizeString = (str) => {
    if (!str) return "";
    return str
        .toString()
        .replace(/\r\n/g, "\n") // Fix Windows line endings
        .replace(/\r/g, "\n")   // Fix Mac line endings
        .split('\n')            // Split into lines
        .map(line => line.trimEnd()) // Trim trailing spaces from each line
        .join('\n')             // Rejoin
        .trim();                // Trim start and end of whole string
};

// --- UPDATED SUBMIT CODE ---
const submitCode = async (req, res) => {
    try {
        const userId = req.user._id;
        const problemId = req.params.id;
        const { code, language } = req.body;
        

        if (!userId || !code || !problemId || !language)
            return res.status(400).send("Some field missing");

        const problem = await Problem.findById(problemId);
        if (!problem) {
            return res.status(404).send("Problem not found");
        }

        // Create initial submission record
        const submittedResult = await Submission.create({
            userId,
            problemId,
            code,
            language,
            status: 'pending',
            testCasesTotal: problem.hiddenTestCases.length
        });

        // Judge0 logic
        const languageId = getLanguageById(language);
        if (!languageId) {
            return res.status(400).send("Invalid language");
        }

        const submissions = problem.hiddenTestCases.map((testcase) => ({
            source_code: code,
            language_id: languageId,
            stdin: normalizeString(testcase.input),
            expected_output: normalizeString(testcase.output)
        }));

        const submitResult = await submitBatch(submissions);
        const resultToken = submitResult.map((value) => value.token);
        const testResult = await submitToken(resultToken);

        let testCasesPassed = 0;
        let runtime = 0;
        let memory = 0;
        let status = 'accepted';
        let errorMessage = null;

        for (const test of testResult) {
            if (test.status_id == 3) {
                testCasesPassed++;
                runtime = runtime + parseFloat(test.time || 0);
                memory = Math.max(memory, test.memory || 0);
            } else {
                if (test.status_id == 4) {
                    status = 'wrong'; 
                    errorMessage = test.stderr;
                } else {
                    status = 'error';
                    errorMessage = test.stderr || test.compile_output;
                }
            }
        }

        if (testCasesPassed !== problem.hiddenTestCases.length) {
            status = status === 'error' ? 'error' : 'wrong';
        }

        // Store the result in Database
        submittedResult.status = status;
        submittedResult.testCasesPassed = testCasesPassed;
        submittedResult.errorMessage = errorMessage;
        submittedResult.runtime = runtime;
        submittedResult.memory = memory;
        await submittedResult.save();

        // --- NEW RANKING & NOTIFICATION LOGIC ---
        let pointsEarned = 0;
        let newBadges = []; 
        let streakNotification = null;

        if (status === 'accepted') {
            // 1. Update Heatmap & Streak (This returns notification if milestone hit)
            streakNotification = await updateStreak(req.user);

            if (!req.user.problemSolved.includes(problemId)) {
                pointsEarned = DIFFICULTY_POINTS[problem.difficulty] || 0;
                
                req.user.problemSolved.push(problemId);
                req.user.totalPoints = (req.user.totalPoints || 0) + pointsEarned;
                
                // 2. Check and Award Badges
                newBadges = await checkAndAwardBadges(req.user, Problem);

                // Add badge notifications to user's tray
                if (newBadges.length > 0) {
                    newBadges.forEach(badgeId => {
                        req.user.notifications.unshift({
                            title: "Badge Unlocked!",
                            message: `Congratulations! You've earned the ${badgeId.toUpperCase()} badge.`,
                            type: "badge"
                        });
                    });
                }
            }
            
            // Save user changes (Points, Heatmap, Streaks, and Badges)
            await req.user.save();
        }

        const accepted = (status == 'accepted');
        res.status(201).json({
            accepted,
            totalTestCases: submittedResult.testCasesTotal,
            passedTestCases: testCasesPassed,
            pointsEarned: pointsEarned, 
            newBadges: newBadges, 
            notification: streakNotification, // This triggers the pop-up on /home
            runtime,
            memory
        });

    } catch (err) {
        console.error(err);
        res.status(400).send("Error: " + err);
    }
}

// --- YOUR createProblem function (Exactly as provided) ---
const createProblem = async (req, res) => {
    const { title, description, difficulty, tags, 
            visibleTestCases, hiddenTestCases, startCode, 
            referenceSolution } = req.body;

    try {
        for (const { language, completeCode } of referenceSolution) {
            const languageId = getLanguageById(language);

            const submissions = visibleTestCases.map((testcase) => ({
                source_code: completeCode,
                language_id: languageId,
                stdin: normalizeString(testcase.input),
                expected_output: normalizeString(testcase.output)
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

        await Problem.create(sanitizedBody);
        res.status(201).send("Problem Saved Successfully");
    } catch (err) {
        res.status(400).send("Error: " + err.message);
    }
}

// --- YOUR updateProblem function (Exactly as provided) ---
const updateProblem = async (req, res) => {
    const { id } = req.params;
    const { referenceSolution, visibleTestCases, hiddenTestCases } = req.body;

    try {
        if (!id) return res.status(400).send("Problem Id is required");

        const DSAProblem = await Problem.findById(id);
        if (!DSAProblem) return res.status(404).send("Problem not found");

        for (const { language, completeCode } of referenceSolution) {
            const languageId = getLanguageById(language);

            const submissions = visibleTestCases.map((testcase) => ({
                source_code: completeCode,
                language_id: languageId,
                stdin: normalizeString(testcase.input),
                expected_output: normalizeString(testcase.output)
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

        const updatedData = {
            ...req.body,
            visibleTestCases: visibleTestCases.map(tc => ({
                ...tc, input: normalizeString(tc.input), output: normalizeString(tc.output)
            })),
            hiddenTestCases: hiddenTestCases.map(tc => ({
                ...tc, input: normalizeString(tc.input), output: normalizeString(tc.output)
            }))
        };

        const updatedProblem = await Problem.findByIdAndUpdate(id, updatedData, { runValidators: true, new: true });
        res.status(200).send(updatedProblem);
    } catch (err) {
        res.status(400).send("Error: " + err.message);
    }
}

// --- YOUR deleteProblem (Exactly as provided) ---
const deleteProblem = async (req,res)=>{    
    const {id} = req.params;
    try{
        if(!id) return res.status(400).send("Problem Id is required");
        const DSAProblem = await Problem.findById(id);
        if(!DSAProblem) return res.status(404).send("Problem not found");
        await Problem.findByIdAndDelete(id);
        res.status(200).send("Problem Deleted Successfully");
    }
    catch(err){ res.status(400).send("Error: "+err); }
}

// --- YOUR getProblemById (Exactly as provided) ---
const getProblemById = async (req,res)=>{
    const {id} = req.params;
    try{
        if(!id) return res.status(400).send("Problem Id is required");
        const getProblem = await Problem.findById(id).select('_id title description difficulty tags visibleTestCases startCode referenceSolution');
        if(!getProblem) return res.status(404).send("Problem not found");
        res.status(200).send(getProblem);
    }
    catch(err){ res.status(400).send("Error: "+err); }
}

// --- YOUR getAllProblems (Exactly as provided) ---
const getAllProblems = async (req,res)=>{
    try{
        const getAllProblems = await Problem.find({}).select('_id title difficulty tags');
        if(getAllProblems.length===0) return res.status(404).send("Problem not found");
        res.status(200).send(getAllProblems);
    }
    catch(err){ res.status(400).send("Error: "+err); }
}

// --- YOUR solvedAllProblemsbyUser (Exactly as provided) ---
const solvedAllProblemsbyUser = async (req,res)=>{
    try{
        const userId = req.user;
        const result = await User.findById(userId).populate({
            path :"problemSolved",
            select:"_id title difficulty tags"
        });
        res.status(200).send(result.problemSolved);
    }
    catch(err){ res.status(400).send("Error: "+err); }
}

// --- YOUR submittedProblem (Exactly as provided) ---
const submittedProblem = async (req, res) => {
    try {
        const userId = req.user._id;
        const problemId = req.params.pid;
        const ans = await Submission.find({ userId, problemId });
        return res.status(200).json(ans); 
    } catch (err) {
        console.error(err);
        return res.status(500).send("Internal Server Error"); 
    }
}

// --- YOUR runCode (Exactly as provided) ---
const runCode = async(req,res)=>{
    try{
         const userId = req.user._id;
         const problemId = req.params.id;
         const {code,language} = req.body;
  
        if(!userId||!code||!problemId||!language)
          return res.status(400).send("Some field missing");
  
        const problem =  await Problem.findById(problemId);
        if(!problem) return res.status(404).send("Problem not found");
  
        const languageId = getLanguageById(language);
        if(!languageId) return res.status(400).send("Invalid language");
  
        const submissions = problem.visibleTestCases.map((testcase)=>({
            source_code:code,
            language_id: languageId,
            stdin: normalizeString(testcase.input),
            expected_output: normalizeString(testcase.output)
        }));
  
        const submitResult = await submitBatch(submissions);
        const resultToken = submitResult.map((value)=> value.token);
        const testResult = await submitToken(resultToken);
        res.status(201).send(testResult);
   }
   catch(err){ res.status(400).send("Error: "+err); }
}

module.exports = { 
    submitCode, runCode, createProblem, updateProblem, 
    deleteProblem, getProblemById, getAllProblems, 
    solvedAllProblemsbyUser, submittedProblem 
};
// const submissions = [
//     {
//       "language_id": 46,
//       "source_code": "echo hello from Bash",
//       stdin:23,
//       expected_output:43,
//     },
//     {
//       "language_id": 123456789,
//       "source_code": "print(\"hello from Python\")"
//     },
//     {
//       "language_id": 72,
//       "source_code": ""
//     }
//   ]

