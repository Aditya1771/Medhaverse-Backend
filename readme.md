
🌌 Medhaverse Backend

Medhaverse is a robust, feature-rich competitive programming and collaborative
coding platform backend. It handles real-time code execution, algorithmic
contests, team-based hackathons, and AI-driven mentorship.

🚀 Key Features

🧠 AI Mentorship (Chaitanya AI)

  - Socratic Coaching: Integrated with Google Gemini to provide hints and
    strategy summaries.
  - Context-Aware: Analyzes problem descriptions and user code to provide
    precise technical insights.

🎮 Gamification & Engagement

  - Streak Engine: Tracks daily consistency with a submission calendar
    (heatmap).
  - Badge System: Automated badge awarding for solving milestones
    (1, 5, 10... 100 problems).
  - Leaderboard: Global ranking system based on total points (Easy: 1,
    Medium: 2, Hard: 4).

🏆 Contests & Hackathons

  - Timed Contests: Automatic leaderboard generation based on points and time.
  - Hackathons: Team management via invite codes, project submissions, and
    judge-based scoring.

🛠️ Technical Implementation Details

🔑 Security & Environment

To generate a secure JWT_SECRET_KEY, run the following command in your terminal:

node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

📡 Network Layer: Axios vs Fetch

We use Axios for all external API calls (Judge0/Piston) because:

| Feature            | Axios                    | Fetch                                |
| :----------------- | :----------------------- | :----------------------------------- |
| **JSON Parsing**   | Automatic                | Manual (`.json()`)                   |
| **Error Handling** | Throws error for 4xx/5xx | Only for network errors              |
| **Syntax**         | Cleaner & Concise        | Verbose                              |
| **Node Support**   | Native/Widely used       | Requires polyfills in older versions |

🏗️ Create Problem Workflow

To ensure data integrity, the system follows a strict validation flow before
saving a problem to the database:

1.  Admin Input: Provide Title, Description, and Testcases.
2.  Reference Solution: Admin must provide a working solution.
3.  Execution: The system runs the reference solution against visible testcases.
4.  Validation: Compare outputs.
      - All Correct: Problem is saved to DB.
      - Mismatch: Problem is rejected to prevent broken challenges.

🔍 Data Management

📑 Pagination Logic

To handle large lists of problems, we use the skip and limit approach:

  - Limit: Number of problems per page (e.g., 10).
  - Skip Formula: (page - 1) * limit

// Example: Fetching Page 2
const page = 2;
const limit = 10;
const skip = (page - 1) * limit;

await Problem.find().skip(skip).limit(limit);

🧪 Advanced Filtering

The API supports fine-grained filtering to help users find specific challenges:

// Filter by Difficulty and Tags
await Problem.find({
    difficulty: 'easy',
    tags: 'array'
});

// Advanced logic (Votes >= 100, Tags in list)
await Problem.find({
    votes: { $gte: 100 },
    tags: { $in: ["array", "hashmap"] }
});

🔗 Data Population

Using Mongoose populate, we transform ObjectIDs into full document data for a
richer frontend experience:

// Fetch user and replace problem IDs with full problem objects
const result = await User.findById(userId).populate("problemSolved");

📁 File Structure

src/
├── config/             # DB (MongoDB) & Redis configs
├── controllers/        # Logic for Auth, Contests, Problems, AI
├── middleware/         # Auth & Admin guards
├── models/             # Mongoose Schemas (User, Problem, Submission)
├── routes/             # API Endpoints
├── utils/              # Streak/Badge engines, Validators, Axios helpers
└── index.js            # Entry point

⚙️ Installation & Setup

1.  Install Dependencies:
    npm install
2.  Configure .env:
    PORT=your_port
    MONGODB_URI=your_uri
    JWT_SECRET_KEY=your_generated_key
    GEMINI_API_KEY=your_key
    RAPIDAPI_KEY=your_judge0_key
3.  Run Server:
    npm run dev

🛣️ API Endpoints (Quick View)

  - POST /user/register - User Signup
  - POST /problem/create - Admin Problem Creation (with validation)
  - POST /submission/submit/:id - Code evaluation via Judge0
  - POST /ai/chat - Chaitanya AI Mentorship
  - GET /contest/leaderboard/:id - Contest rankings
