const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const submissionSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'user',
    required: true
  },
  problemId: {
    type: Schema.Types.ObjectId,
    ref: 'problem',
    required: true
  },
  code: {
    type: String,
    required: true
  },
  language: {
    type: String,
    required: true,
    enum: ['javascript', 'c++', 'java'] 
  },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'wrong', 'error', 'time limit exceeded', 'memory limit exceeded'],
    default: 'pending'
  },
  runtime: {
    type: Number,  // milliseconds
    default: 0
  },
  memory: {
    type: Number,  // kB
    default: 0
  },
   contestId: {
    type: Schema.Types.ObjectId,
    ref: 'contest',
    default: null // Null if it's a practice submission
  },
  score: { 
    type: Number, 
    default: 0 
  }, 
  errorMessage: {
    type: String,
    default: ''
  },
  testCasesPassed: {
    type: Number,
    default: 0
  },
  testCasesTotal: {  // Recommended addition
    type: Number,
    default: 0
  },
  // ... (Keep your existing fields) ...
  contestId: {
    type: Schema.Types.ObjectId,
    ref: 'contest',
    default: null 
  },
  pointsAwarded: { // To store contest-specific points
    type: Number,
    default: 0
  }

}, { 
  timestamps: true
});

//Compound Index : ham userId and problemId pr indexing kr denge so inko search krna easy rhega and iska use v bhot hai 
//inseat of (index: true) or (unique : true) we will do compound indexing isse memory bachega coz it takes 15% of total dataBase

submissionSchema.index({userId:1,problemId:1}); //ascending order and for descending mark -1
//isme userId pr ham range query kr skte but problemId pr nhi kr skte
// a,b,c == a , ab ,abc pr ham indexing kr skte


// For Contest Leaderboards
// This allows the DB to instantly find all successful submissions for a contest
// and sort them by time (createdAt) to handle tie-breaking.
submissionSchema.index({ contestId: 1, status: 1, createdAt: 1 });


submissionSchema.index({ contestId: 1, status: 1 }); // index for leaderboard

const Submission = mongoose.model('submissions',submissionSchema);

module.exports = Submission;