const express = require("express");
const adminMiddleware = require("../middleware/adminMiddleware");
const problemRouter = express.Router();
const {
  createProblem,
  updateProblem,
  deleteProblem,
  getProblemById,
  getAllProblems,
  solvedAllProblemsbyUser,
  submittedProblem,
  getDailyChallenge,
  getHomeDashboard
} = require("../controllers/userProblem");
const userMiddleware = require("../middleware/userMiddleware");


// here we need admin access for creating, updating and deleting the problem
// create
problemRouter.post("/create",adminMiddleware,createProblem);
// update
problemRouter.patch("/update/:id",adminMiddleware,updateProblem);
// delete
problemRouter.delete("/delete/:id",adminMiddleware,deleteProblem);


// it is public route because anyone can see the problem statement and try to solve it

// daily challenge & home dashboard summary
problemRouter.get("/daily-challenge", userMiddleware, getDailyChallenge);
problemRouter.get("/home-dashboard", userMiddleware, getHomeDashboard);

// fetch
problemRouter.get("/problemById/:id",userMiddleware,getProblemById);
// fetch all
problemRouter.get("/getAllProblems",userMiddleware,getAllProblems);
// problem solved by user
problemRouter.get("/problemsSolvedByUser",userMiddleware,solvedAllProblemsbyUser);

//problem submissted by particular user
problemRouter.get("/submittedProblem/:pid",userMiddleware,submittedProblem);


module.exports = problemRouter;