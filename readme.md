To make the File Structure and the overall document look professional on GitHub,
you should use a Code Block with specific tree symbols and clear section
separators.

Here is the improved, professionally formatted README.md for your backend.

🌌 Medhaverse Backend

Node.js Express MongoDB Redis

Medhaverse is a robust, feature-rich competitive programming and collaborative
coding platform backend. It handles real-time code execution, algorithmic
contests, team-based hackathons, and AI-driven mentorship.

📁 File Structure

src/
├── config/             # Database (MongoDB) & Redis configurations
├── controllers/        # Logic for Auth, Contests, Hackathons, AI, etc.
├── middleware/         # Security & Role-based (Admin/User) guards
├── models/             # Mongoose Schemas (User, Problem, Submission, etc.)
├── routes/             # API Endpoint definitions
├── utils/              # Streak/Badge engines, Validators, Axios helpers
└── index.js            # Entry point of the application

🚀 Key Features

🧠 AI Mentorship (Chaitanya AI)

  - Socratic Coaching: Integrated with Google Gemini to provide hints and
    strategy rather than just code.
  - Context-Aware: Analyzes problem descriptions and user code to provide
    precise technical insights.

🎮 Gamification & Engagement

  - Streak Engine: Tracks daily consistency with a visual submission calendar
    (heatmap).
  - Badge System: Automated badge awarding for solving milestones
    (1, 5, 10... 100 problems).
  - Leaderboard: Global ranking system based on total points (Easy: 1,
    Medium: 2, Hard: 4).

🏆 Contests & Hackathons

  - Timed Contests: Automatic leaderboard generation based on points and
    submission time.
  - Hackathons: Full team management via invite codes, project submissions, and
    judge scoring.

🛠️ Technical Deep Dive

🔑 Security & Environment

Generate a secure JWT_SECRET_KEY using this command:

node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

📡 Network Layer: Axios vs Fetch

We use Axios for all external API calls (Judge0/Piston) for the following
reasons:

| Feature            | Axios                    | Fetch                                |
| :----------------- | :----------------------- | :----------------------------------- |
| **JSON Parsing**   | Automatic                | Manual (`.json()`)                   |
| **Error Handling** | Throws error for 4xx/5xx | Only for network errors              |
| **Syntax**         | Cleaner & Concise        | Verbose                              |
| **Node Support**   | Native/Widely used       | Requires polyfills in older versions |

🏗️ Create Problem Workflow

1.  Admin Input: Provide Title, Description, and Testcases.
2.  Reference Solution: Admin must provide a working solution.
3.  Execution: System runs reference solution against visible testcases.
4.  Validation: All Correct → Save to DB; Mismatch → Reject.

🔍 Data Management

📑 Pagination Logic

// Formula: skip = (page - 1) * limit
const page = 2;
const limit = 10;
const skip = (page - 1) * limit;

await Problem.find().skip(skip).limit(limit);

🧪 Advanced Filtering

// Example: Filter by Difficulty and Tags
await Problem.find({
    difficulty: 'easy',
    tags: { $in: ["array", "hashmap"] }
});

🔗 Data Population

// Transform ObjectIDs into full document data
const result = await User.findById(userId).populate("problemSolved");

⚙️ Installation & Setup

1.  Install Dependencies:

    npm install

2.  Configure .env:

    PORT=3000
    MONGODB_URI=your_mongodb_uri
    JWT_SECRET_KEY=your_secret_key
    GEMINI_API_KEY=your_google_ai_key
    RAPIDAPI_KEY=your_judge0_key

3.  Run Server:

    npm run dev

🛣️ API Endpoints (Quick View)

| Method | Endpoint                   | Description                              |
| :----- | :------------------------- | :--------------------------------------- |
| `POST` | `/user/register`           | User Signup                              |
| `POST` | `/problem/create`          | Admin Problem Creation (with validation) |
| `POST` | `/submission/submit/:id`   | Code evaluation via Judge0               |
| `POST` | `/ai/chat`                 | Chaitanya AI Mentorship                  |
| `GET`  | `/contest/leaderboard/:id` | Contest rankings                         |


Author: Aditya Mishra
