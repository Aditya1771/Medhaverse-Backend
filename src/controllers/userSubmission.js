const Problem = require("../models/problems");
const Submission = require("../models/submission");
const User = require("../models/users");
const Contest = require("../models/contest"); // <--- FIX 1: ADD THIS IMPORT
const {getLanguageById, submitBatch, submitToken} = require("../utils/problemUtility");
const { checkAndAwardBadges } = require("../utils/badgeEngine");
const { updateStreak } = require("../utils/streakEngine");

const normalizeString = (str) => {
    if (!str) return "";
    return str.toString().replace(/\r\n/g, "\n").replace(/\r/g, "\n").split('\n').map(line => line.trimEnd()).join('\n').trim();                
};

const DIFFICULTY_POINTS = { "easy": 1, "medium": 2, "hard": 4 };

const submitCode = async (req, res) => {
    try {
        const userId = req.user._id;
        const problemId = req.params.id;
        const { code, language, contestId } = req.body;

        if (!userId || !code || !problemId || !language)
            return res.status(400).send("Some field missing");

        const problem = await Problem.findById(problemId);
        if (!problem) return res.status(404).send("Problem not found");

        // --- CONTEST VALIDATION ---
        let pointsAwardedAtSubmission = 0;
        if (contestId) {
            const contest = await Contest.findById(contestId);
            if (!contest) return res.status(404).send("Contest not found");

            const now = new Date();
            if (now < contest.startTime || now > contest.endTime) {
                return res.status(400).send("Contest is not currently active.");
            }

            const contestProblem = contest.problems.find(p => p.problemId.toString() === problemId);
            pointsAwardedAtSubmission = contestProblem ? contestProblem.points : 0;
        } else {
            pointsAwardedAtSubmission = DIFFICULTY_POINTS[problem.difficulty] || 0;
        }

        // Create initial submission record
        const submittedResult = await Submission.create({
            userId,
            problemId,
            contestId: contestId || null,
            code,
            language,
            status: 'pending',
            testCasesTotal: problem.hiddenTestCases.length
        });

        // Judge0 logic
        const languageId = getLanguageById(language);
        if (!languageId) return res.status(400).send("Invalid language");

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
                runtime += parseFloat(test.time || 0);
                memory = Math.max(memory, test.memory || 0);
            } else {
                status = test.status_id == 4 ? 'wrong' : 'error';
                errorMessage = test.stderr || test.compile_output;
            }
        }

        if (testCasesPassed !== problem.hiddenTestCases.length) {
            status = status === 'error' ? 'error' : 'wrong';
        }

        submittedResult.status = status;
        submittedResult.testCasesPassed = testCasesPassed;
        submittedResult.errorMessage = errorMessage;
        submittedResult.runtime = runtime;
        submittedResult.memory = memory;

        if (status === 'accepted') {
            submittedResult.pointsAwarded = pointsAwardedAtSubmission;
        }
        await submittedResult.save();

        // --- RANKING LOGIC ---
        let pointsEarned = 0;
        let newBadges = []; 
        let streakNotification = null;

        if (status === 'accepted') {
            streakNotification = await updateStreak(req.user);

            // Check if solved before (using string comparison for safety)
            const alreadySolved = req.user.problemSolved.map(id => id.toString()).includes(problemId.toString());

            if (contestId) {
                // CASE: Contest Mode
                 submittedResult.pointsAwarded = pointsAwardedAtSubmission;
                
                // Logical Improvement: Even in contest, add to solved list if it's their first time
                if (!alreadySolved) {
                    req.user.problemSolved.push(problemId);
                }
            } else {
                // CASE: Practice Mode
                if (!alreadySolved) {
                    pointsEarned = pointsAwardedAtSubmission;
                    req.user.problemSolved.push(problemId);
                    req.user.totalPoints = (req.user.totalPoints || 0) + pointsEarned;
                    
                    newBadges = await checkAndAwardBadges(req.user, Problem);
                    if (newBadges.length > 0) {
                        newBadges.forEach(badgeId => {
                            req.user.notifications.unshift({
                                title: "Badge Unlocked!",
                                message: `Congratulations! Your neural network has evolved. You've earned the ${badgeId.replace(/-/g, ' ').toUpperCase()} badge.`,
                                type: "badge"
                            });
                        });
                    }
                }
            }
            await req.user.save();
        }
         // Save the points awarded to the submission record
        await submittedResult.save();

        res.status(201).json({
            accepted: (status == 'accepted'),
            totalTestCases: submittedResult.testCasesTotal,
            passedTestCases: testCasesPassed,
            pointsEarned: contestId ? 0 : pointsEarned, 
            isContest: !!contestId,
            newBadges: newBadges, 
            notification: streakNotification,
            runtime,
            memory,
        });

    } catch (err) {
        console.error(err);
        res.status(400).send("Error: " + err);
    }
}



const runCode = async(req,res)=>{
     try{
          const userId = req.user._id;
          const problemId = req.params.id;

          
          const {code,language} = req.body;
   
         if(!userId||!code||!problemId||!language)
           return res.status(400).send("Some field missing");
   
       //    Fetch the problem from database
          const problem =  await Problem.findById(problemId);
          if(!problem){
              return res.status(404).send("Problem not found");
          }
       
       //    Judge0 code ko submit karna hai
   
       const languageId = getLanguageById(language);
       if(!languageId){
             return res.status(400).send("Invalid language");
       }
   
       const submissions = problem.visibleTestCases.map((testcase)=>({
           source_code:code,
           language_id: languageId,
           stdin: normalizeString(testcase.input), // Normalization
           expected_output: normalizeString(testcase.output) // Normalization
       }));
   
   
       const submitResult = await submitBatch(submissions);
       
       const resultToken = submitResult.map((value)=> value.token);
   
       const testResult = await submitToken(resultToken);
       
       res.status(201).send(testResult);
        

    }
    catch(err){
        res.status(400).send("Error: "+err);
    }

}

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