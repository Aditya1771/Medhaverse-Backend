# 🌌 MedhaVerse Backend — Engineering Architecture & Technical Documentation

> **MedhaVerse** is a full-featured, scalable competitive programming, algorithmic assessment, collaborative contest, and team hackathon platform backend. It orchestrates sandboxed multi-language code execution, complex gamification mechanics, and AI-driven real-time pedagogical mentorship.

---

## 📑 Table of Contents

1. [System Architecture & Topology](#1-system-architecture--topology)
2. [Architectural & Design Decisions](#2-architectural--design-decisions)
   - [Network Layer: Axios vs. Native Fetch](#network-layer-axios-vs-native-fetch)
   - [Hybrid Authentication: Stateless Tokens with Stateful Redis Invalidation](#hybrid-authentication-stateless-tokens-with-stateful-redis-invalidation)
   - [Remote Sandboxing: Asynchronous Batch Execution & Polling State Machine](#remote-sandboxing-asynchronous-batch-execution--polling-state-machine)
3. [Data Architecture & Management](#3-data-architecture--management)
   - [Entity Relationships & Schemas](#entity-relationships--schemas)
   - [Pagination Logic & Optimization](#pagination-logic--optimization)
   - [Querying & Advanced Filtering](#querying--advanced-filtering)
   - [Referential Population & Security Projections](#referential-population--security-projections)
   - [Cascading Lifecycle Hooks](#cascading-lifecycle-hooks)
4. [Core Engine Specifications](#4-core-engine-specifications)
   - [Problem Creation & Pre-Validation Engine](#problem-creation--pre-validation-engine)
   - [Code Evaluation & Execution Pipeline](#code-evaluation--execution-pipeline)
   - [Gamification Engine (Streaks, Heatmap, Badges, Points)](#gamification-engine-streaks-heatmap-badges-points)
   - [Timed Contest Engine & Standings Aggregation](#timed-contest-engine--standings-aggregation)
   - [Hackathon & Team Collaboration Engine](#hackathon--team-collaboration-engine)
   - [Chaitanya AI Streaming Mentorship](#chaitanya-ai-streaming-mentorship)
5. [Security & Access Control Layer](#5-security--access-control-layer)
   - [Rate Limiting Controls](#rate-limiting-controls)
   - [Authorization Tiers & Guards](#authorization-tiers--guards)
6. [Comprehensive File & Directory Breakdown](#6-comprehensive-file--directory-breakdown)
7. [Complete API Specification Catalog](#7-complete-api-specification-catalog)
   - [Authentication & User Accounts (`/user`)](#authentication--user-accounts-user)
   - [Problem Repository (`/problem`)](#problem-repository-problem)
   - [Code Evaluation (`/submission`)](#code-evaluation-submission)
   - [Contest Operations (`/contest`)](#contest-operations-contest)
   - [Hackathon Management (`/hackathon`)](#hackathon-management-hackathon)
   - [AI Doubt Solver (`/ai`)](#ai-doubt-solver-ai)
8. [Configuration Parameters & Operational Setup](#8-configuration-parameters--operational-setup)

---

## 1. System Architecture & Topology

MedhaVerse decouples user management, algorithmic problem evaluation, contest timing, and conversational AI into modular services supported by persistent storage, distributed caching, and containerized evaluation engines.

```mermaid
flowchart TD
    subgraph ClientLayer["Client Layer"]
        UI["Web Client Application<br/>(React / Vite Single Page Application)"]
    end

    subgraph GatewayLayer["Gateway & Security Layer"]
        CORS["CORS & Cookie Parser<br/>(Origin Verification, Credential Propagation)"]
        RateLimit["Rate Limiter Middleware<br/>(Redis Cooldown Checks)"]
        AuthGuards["Role & Identity Middleware<br/>(JWT Signature & Token Blocklist)"]
    end

    subgraph ServiceLayer["MedhaVerse Core Services"]
        AuthSvc["Authentication & Profile Service"]
        ProbSvc["Problem & Validation Service"]
        EvalSvc["Submission & Evaluation Pipeline"]
        ContSvc["Contest & Ranking Service"]
        HackSvc["Hackathon & Team Collaboration Service"]
        AISvc["Chaitanya AI Streaming Service"]
    end

    subgraph UtilityLayer["Core Algorithmic Engines"]
        StreakEng["Streak & Calendar Engine"]
        BadgeEng["Milestone Badge Engine"]
        JudgeFmt["Judge0 Diagnostic Formatter"]
        BatchPoll["Batch Execution & Polling Engine"]
    end

    subgraph StorageLayer["Data & Cache Infrastructure"]
        MongoDB[("MongoDB Database<br/>Users, Problems, Submissions, Contests, Teams")]
        RedisCache[("Redis In-Memory Store<br/>Token Blocklist, Cooldown Locks")]
    end

    subgraph ExternalServices["External Cloud Integrations"]
        Judge0Cloud["Judge0 CE Isolated Sandbox<br/>(Multi-Language Compiler & Runner)"]
        GeminiCloud["Google Gemini 2.5 Flash<br/>(Real-Time Generative Streaming)"]
    end

    UI -->|HTTP Requests with Cookies| CORS
    CORS --> RateLimit
    RateLimit --> AuthGuards
    AuthGuards --> ServiceLayer

    AuthSvc --> MongoDB
    AuthSvc --> RedisCache

    ProbSvc --> UtilityLayer
    ProbSvc --> MongoDB
    ProbSvc --> Judge0Cloud

    EvalSvc --> UtilityLayer
    EvalSvc --> MongoDB
    EvalSvc --> Judge0Cloud

    ContSvc --> MongoDB
    HackSvc --> MongoDB

    AISvc --> GeminiCloud

    UtilityLayer --> StreakEng
    UtilityLayer --> BadgeEng
    UtilityLayer --> JudgeFmt
    UtilityLayer --> BatchPoll
```

---

## 2. Architectural & Design Decisions

### Network Layer: Axios vs. Native Fetch

External integrations with Judge0 CE and third-party APIs rely on **Axios** rather than native Fetch due to architectural considerations:

| Dimension | Axios | Native Fetch | Architectural Rationale for MedhaVerse |
| :--- | :--- | :--- | :--- |
| **JSON Serialization** | Automatic request serialization and response parsing. | Requires explicit `.json()` stream consumption. | Eliminates boilerplate across multi-stage batch polling routines. |
| **Error Handling Boundary** | Automatically rejects promises for HTTP 4xx and 5xx status codes. | Resolves successfully on 4xx/5xx; requires manual `res.ok` checks. | Prevents silent failures during remote sandbox execution when quota or payload limits are reached. |
| **Header Configuration** | Unified default header configurations across batch dispatch. | Must be manually recreated on every fetch call. | RapidAPI authorization headers (`x-rapidapi-key`) remain consistent and centralized. |
| **Data Normalization** | Consistent object structure returned under `response.data`. | Variable depending on response body parsing strategy. | Standardizes data extraction for rapid status evaluation across tokens. |

---

### Hybrid Authentication: Stateless Tokens with Stateful Redis Invalidation

MedhaVerse uses a hybrid authentication model combining the scalability of JSON Web Tokens with immediate invalidation:

1. **Stateless Issuance**:
   - Upon successful credential verification, the system issues a signed JWT containing user identification and authorization roles.
   - The token is placed into an HTTP-only browser cookie with a 7-day expiration lifespan, mitigating Cross-Site Scripting (XSS) risks.
2. **Stateful Invalidation (Logout Blocklist)**:
   - When a user signs out, waiting for token expiration creates an unacceptable security window.
   - The logout routine extracts the token's precise expiration timestamp, writes a record into Redis keyed by `token:<token>`, and assigns a Time-To-Live (TTL) matching the token's remaining validity.
   - All subsequent incoming requests pass through middleware that cross-references Redis. If found in the blocklist, the request is rejected immediately with HTTP 401 Unauthorized.
   - Redis automatically purges expired tokens, preventing unconstrained memory growth.

---

### Remote Sandboxing: Asynchronous Batch Execution & Polling State Machine

To evaluate user-submitted code securely without compromising host infrastructure, MedhaVerse delegates execution to containerized sandbox environments:

- **Batch Enqueueing**: Rather than executing test cases serially, all hidden test cases for a problem are normalized, serialized into base64 strings, and posted as an atomic batch.
- **Polling State Machine**: The server captures batch tokens and executes an asynchronous polling cycle:
  - Intervals are managed at 1-second ticks for up to 30 attempts.
  - The evaluation transitions from `in_queue` and `processing` states until every case achieves a final resolution (`status_id > 2`).
  - If the cumulative runtime exceeds 30 seconds, an operational timeout error is raised.

---

## 3. Data Architecture & Management

### Entity Relationships & Schemas

The database layer utilizes Mongoose schemas structured to optimize query performance and referential integrity:

```mermaid
erDiagram
    USER ||--o{ SUBMISSION : submits
    USER ||--o{ CONTEST : creates
    USER }o--o{ CONTEST : participates
    USER ||--o{ HACKATHON : organizes
    USER }o--o{ HACKATHON : judges
    USER }o--o{ TEAM : belongs_to
    
    PROBLEM ||--o{ SUBMISSION : tested_against
    CONTEST ||--o{ PROBLEM : includes
    CONTEST ||--o{ SUBMISSION : tracks
    
    HACKATHON ||--o{ TEAM : registers
    HACKATHON ||--o{ HACKATHON_SUBMISSION : receives
    TEAM ||--o| HACKATHON_SUBMISSION : authors
```

- **User Entity**: Stores identity credentials, authorization roles (`user`, `admin`), solved problem references, total points, streaks, heatmaps, badges, and notification queues.
- **Problem Entity**: Encapsulates challenge metadata, constraints, execution thresholds (time and memory), starter code templates, and decoupled sets of visible versus hidden test cases.
- **Submission Entity**: Records code submissions, language identifiers, execution diagnostics, memory utilization, runtimes, per-test-case results, and contest links.
- **Contest Entity**: Manages competitive timeframes, attached problem sets with point overrides, participation rosters, and private access credentials.
- **Hackathon Entities**: Coordinates multi-track hackathons, flexible team sizes, unique invite codes, project submissions (GitHub, demo links), and multi-judge scorecards.

---

### Pagination Logic & Optimization

To maintain consistent latency and bounded memory consumption when cataloging large problem libraries, pagination uses deterministic skip-and-limit operations:

$$\text{Skip Offset} = (\text{Page Number} - 1) \times \text{Page Size}$$

- **Execution Strategy**: The query pipeline applies `.skip()` and `.limit()` modifiers to database cursors.
- **Payload Minimization**: Large collections exclude heavy fields (such as comprehensive test suites and reference solutions) on catalog views, preserving network throughput and client memory.

---

### Querying & Advanced Filtering

The problem search engine supports multi-attribute filtering to help users discover challenges:

- **Difficulty Bucketing**: Categorization into `easy`, `medium`, and `hard` tiers.
- **Tag Intersection**: Matching against specific algorithmic classifications (such as dynamic programming, graph theory, or arrays) using array containment operators.
- **Compound Match Queries**: Combining categorization, company tags, and minimum acceptance thresholds into singular database queries.

---

### Referential Population & Security Projections

MedhaVerse uses controlled document population to provide rich relational context while protecting sensitive challenge data:

- **Workspace Data Sanitization**: When a user retrieves problem details or contest challenges, hidden test cases and internal reference solutions are strictly excluded from the query projection.
- **Profile Aggregation**: When querying user profiles, problem references are populated with titles, difficulty classifications, and categories, giving the frontend complete metadata without redundant queries.
- **Contest Submissions**: Contest standings populate only public display attributes (`firstName`, `lastName`, `profilePicture`), preventing exposure of internal user identifiers.

---

### Cascading Lifecycle Hooks

Mongoose lifecycle hooks enforce referential integrity across document deletions:

- **Account Deletion Cascade**: When a user account is deleted, a `post("findOneAndDelete")` hook triggers a cascade that purges all submission records authored by that user.
- **Problem Deletion Cascade**: When an administrator deletes a problem:
  1. Points earned from the problem are calculated according to its difficulty.
  2. All users who solved the problem have their `totalPoints` decremented and the problem ID removed from their `problemSolved` array.
  3. All historical submission logs associated with the problem are deleted.
  4. The problem reference is purged from any active or scheduled contests.
- **Contest Deletion Cascade**: Deleting a contest cleans up all contest-bound submissions and removes the contest entry from participants' competition histories.

---

## 4. Core Engine Specifications

### Problem Creation & Pre-Validation Engine

To guarantee that broken or unsolvable challenges are never published, MedhaVerse implements a strict **four-stage verification pipeline** before persisting any problem:

```mermaid
flowchart LR
    Step1["1. Admin Input<br/>Title, Description, Limits, Test Cases"] --> Step2["2. Solution Ingestion<br/>Multi-Language Reference Code"]
    Step2 --> Step3["3. Sandbox Verification<br/>Run Reference against Visible Cases"]
    Step3 --> Step4{"4. Status Assertion<br/>Status == Accepted?"}
    Step4 -- Yes --> Step5["5. Database Persistence<br/>Commit Problem to Database"]
    Step4 -- No --> Step6["6. Hard Rejection<br/>Return Error with Diagnostics"]
```

1. **Input Ingestion**: Administrator supplies problem parameters, execution limits, visible test cases, and hidden test cases.
2. **Reference Solution Validation**: For every supported language provided in the reference solution array, the engine encodes the source code and dispatches it against all visible test cases in the sandbox.
3. **Execution Verification**: The system evaluates outputs from the sandbox. If any reference solution fails to compile, exceeds execution limits, or produces an incorrect answer, creation is rejected.
4. **Sanitized Persistence**: Only challenges passing all verification stages are written to the database, ensuring that every published problem has a verified working solution.

---

### Code Evaluation & Execution Pipeline

The execution engine processes user submissions through a standardized evaluation pipeline:

- **String Normalization**: Input and expected output streams are normalized to unify carriage returns (`\r\n` $\rightarrow$ `\n`), strip trailing whitespace, and prevent false-negative comparisons caused by platform line-ending mismatches.
- **Status Precedence Hierarchy**: When evaluating multi-test-case batches, the overall status is determined by strict diagnostic precedence:

$$\text{Compilation Error} \succ \text{Runtime Errors (SIGSEGV, NZEC)} \succ \text{Time Limit Exceeded} \succ \text{Wrong Answer} \succ \text{Accepted}$$

- **Diagnostic Extraction**: Captures standard error, compiler outputs, and the first failing test case index to provide actionable feedback while keeping hidden test case inputs secure.

---

### Gamification Engine (Streaks, Heatmap, Badges, Points)

The gamification engine drives engagement through automated streak tracking, visual heatmaps, milestone badges, and global rankings:

#### 1. Daily Streak Engine
- **Local Timezone Resolution**: Evaluates timestamps using local calendar dates (`YYYY-MM-DD`) to avoid UTC day-boundary drift.
- **Midnight Difference Calculation**: Computes the elapsed time between the start of the current calendar day and the user's last solved submission:
  - **Consecutive Day**: If exactly one calendar day has elapsed, the current streak increments by one. Hitting milestones (every 5 consecutive days) queues an in-app achievement notification. Longest streaks are updated if the current streak exceeds the historical peak.
  - **Same Day**: If solved on the same calendar day, the streak is maintained without double-incrementing.
  - **Broken Streak**: If more than one day has elapsed, the active streak resets to 1, notifying the user that a new streak has begun.
- **Passive Expiration (Streak Validation)**: On session authentication or profile retrieval, if more than 24 hours have elapsed without a solve, the active streak resets to 0 and logs a "Streak Lost" notification.

#### 2. Submission Heatmap Calendar
- Persisted within a specialized document Map associating calendar strings (`YYYY-MM-DD`) with submission counts.
- Mongoose is explicitly notified of map updates via change tracking, allowing the frontend to render GitHub-style activity heatmaps.

#### 3. Milestone Badge System
- Automatically monitors total solved counts and problem creation metrics against milestone tiers:

| Badge Identifier | Trigger Requirement | Classification |
| :--- | :--- | :--- |
| `1-solved` | Solve 1 Problem | Algorithmic Milestone |
| `5-solved` | Solve 5 Problems | Algorithmic Milestone |
| `10-solved` | Solve 10 Problems | Algorithmic Milestone |
| `25-solved` | Solve 25 Problems | Algorithmic Milestone |
| `50-solved` | Solve 50 Problems | Algorithmic Milestone |
| `100-solved` | Solve 100 Problems | Algorithmic Milestone |
| `creator-1` | Author 1 Approved Problem | Creator Milestone |

- Badges are awarded idempotently—once unlocked, duplicate badges are omitted.

#### 4. Global Leaderboard & Difficulty Scoring
- Solved challenges award points scaled by difficulty:
  - **Easy**: +1 Point
  - **Medium**: +2 Points
  - **Hard**: +4 Points
- Points are indexed in descending order on the user collection, allowing high-throughput retrieval of global leaderboard standings.

---

### Timed Contest Engine & Standings Aggregation

The contest engine powers timed competitive programming events:

- **Lifecycle Virtuals**: Contest states are computed dynamically from current timestamps:
  - $\text{Current Time} < \text{Start Time} \implies \text{Upcoming}$
  - $\text{Start Time} \le \text{Current Time} \le \text{End Time} \implies \text{Live}$
  - $\text{Current Time} > \text{End Time} \implies \text{Ended}$
- **Anti-Cheat Standings Concealment**: To maintain competitive integrity and prevent tactical submission timing, contest leaderboards are hidden while the contest is active. Requests return HTTP 403 Forbidden along with the contest's `revealTime`.
- **Leaderboard Aggregation Pipeline**: Once ended, standings are calculated using a database aggregation pipeline:
  1. Filters submissions matching the contest ID with an `accepted` status.
  2. Groups submissions by user ID, calculating the sum of awarded points.
  3. Tracks the timestamp of the latest accepted submission for time-based tie-breaking.
  4. Sorts participants by total points descending, then by last submission time ascending.
  5. Joins public user details for clean display.

---

### Hackathon & Team Collaboration Engine

Supports multi-track collaborative hackathons:

- **Slugified URL Routing**: Automatically generates readable, URL-safe slugs combined with randomized hex entropy to support shareable routes.
- **Team Management & Invite System**:
  - Teams can be formed by an initial leader up to defined capacity limits (`maxTeamSize`).
  - Generates secure 6-character uppercase hex invite codes for joining.
  - Restricts leaders from leaving without disbanding or transferring ownership.
- **Project Submissions**: Teams submit comprehensive project dossiers including repository URLs, deployed demonstrations, video overviews, and technology tags.
- **3D Judging System**: Judges score submissions across three distinct criteria rated on a 1–10 scale:
  1. **Innovation**: Originality and creative problem-solving.
  2. **Technical Complexity**: Architecture and technical execution.
  3. **Presentation & UI**: Design, polish, and documentation.
- Scores are averaged across all assigned judges to produce final hackathon standings.

---

### Chaitanya AI Streaming Mentorship

An integrated conversational mentorship service powered by Google Gemini:

- **Socratic Pedagogical Methodology**: The AI acts as a Competitive Programming Coach. Rather than providing direct solutions, it guides users with targeted questions about algorithmic bottlenecks and time/space trade-offs.
- **Context Injection**: Every prompt automatically incorporates the problem title, description, constraints, visible test cases, and the user's active workspace code.
- **Strict Formatting Protocols**:
  - Computational complexities are formatted in LaTeX: $O(N \log N)$, $O(1)$.
  - Code outputs and data structures are illustrated using ASCII diagrams.
  - Solutions are locked to the language currently detected in the user's code editor.
  - Responses include strategy summaries, commented implementations, and trace dry runs.
- **Real-Time Streaming**: Uses HTTP chunked transfer encoding (`Transfer-Encoding: chunked`), streaming tokens directly to the client as they are generated for low-latency interactions.

---

## 5. Security & Access Control Layer

### Rate Limiting Controls

- **Submission Cooldowns**: Evaluates submission frequency using Redis key locks (`submit_cooldown:<userId>`).
- Enforces a 10-second cooldown period between consecutive code evaluations.
- Requests violating the cooldown are rejected with HTTP 429 Too Many Requests, protecting sandbox infrastructure from resource exhaustion.

### Authorization Tiers & Guards

The backend enforces three distinct authorization tiers:

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> CookieCheck{"Cookie Present & Valid?"}
    
    CookieCheck -- No --> PublicRoute{"Public Endpoint?"}
    PublicRoute -- Yes --> ExecPublic["Execute Handler"]
    PublicRoute -- No --> Err401["HTTP 401 Unauthorized"]
    
    CookieCheck -- Yes --> BlacklistCheck{"In Redis Blacklist?"}
    BlacklistCheck -- Yes --> Err401
    BlacklistCheck -- No --> AttachUser["Hydrate req.user"]
    
    AttachUser --> AdminCheck{"Requires Admin Role?"}
    AdminCheck -- No --> ExecUser["Execute User Handler"]
    AdminCheck -- Yes --> RoleMatch{"Role === 'admin'?"}
    RoleMatch -- Yes --> ExecAdmin["Execute Admin Handler"]
    RoleMatch -- No --> Err403["HTTP 403 Forbidden"]
```

1. **Public Tier**: Accessible without authentication tokens (e.g., user signup, login, global leaderboard).
2. **Authenticated User Tier (`userMiddleware`)**: Requires a valid JWT cookie not present in the Redis invalidation blocklist. Hydrates user context into `req.user`.
3. **Administrator Tier (`adminMiddleware`)**: Enforces authentication validation and requires `role === 'admin'`. Rejects non-administrative users with HTTP 403 Forbidden.

---

## 6. Comprehensive File & Directory Breakdown

```
MedhaVerse/
│
├── ratelimiter.js
│   └── Redis-backed cooldown middleware enforcing 10-second submission throttles per user.
│
├── src/
│   ├── index.js
│   │   └── Server bootstrap: configures CORS, cookie parsers, JSON body limits, mounts routers,
│   │       connects to MongoDB and Redis in parallel, and starts HTTP listeners.
│   │
│   ├── config/
│   │   ├── db.js
│   │   │   └── Mongoose connection lifecycle manager connecting to persistent storage.
│   │   └── redis.js
│   │       └── Redis client initialization handling host, port, credentials, and socket connections.
│   │
│   ├── middleware/
│   │   ├── userMiddleware.js
│   │   │   └── Authentication guard verifying JWT signatures, database user existence,
│   │   │       and Redis session blocklists.
│   │   └── adminMiddleware.js
│   │       └── Administrative guard verifying authentication credentials and role permissions.
│   │
│   ├── models/
│   │   ├── users.js
│   │   │   └── User schema: credentials, points, streaks, heatmaps, badges, notifications,
│   │   │       contest ratings, and cascade-delete hooks.
│   │   ├── problems.js
│   │   │   └── Challenge schema: constraints, limits, visible/hidden test cases, starter code,
│   │   │       reference solutions, and post-delete point/contest cascades.
│   │   ├── submission.js
│   │   │   └── Submission schema: compound indexes, execution times, memory usage,
│   │   │       detailed test case results, and compiler errors.
│   │   ├── contest.js
│   │   │   └── Timed competition schema: dynamic lifecycle virtuals, problem point mappings,
│   │   │       private access passwords, and cascade cleanup.
│   │   ├── hackathon.js
│   │   │   └── Hackathon schema: slug generation, multi-track prizes, team limits, and judge panels.
│   │   ├── hackteam.js
│   │   │   └── Team schema: leader permissions, membership rosters, and unique 6-character invite codes.
│   │   └── hacksubmission.js
│   │       └── Project submission schema: repository links, demo URLs, and 3D judge scoring sheets.
│   │
│   ├── utils/
│   │   ├── validator.js
│   │   │   └── Validates user registration fields, email syntax, and password strength.
│   │   ├── badgeEngine.js
│   │   │   └── Evaluates solved problem counts and problem creation milestones against badge tiers.
│   │   ├── streakEngine.js
│   │   │   └── Local timezone date mapping, midnight difference tracking, streak increments,
│   │   │       resets, and passive expiration checks.
│   │   ├── judge0Formatter.js
│   │   │   └── Decodes base64 outputs, maps status codes, normalizes execution metrics,
│   │   │       and determines error precedence.
│   │   └── problemUtility.js
│   │       └── Maps language identifiers (C++, Java, JS), handles base64 serialization,
│   │           dispatches batch jobs, and polls for execution results.
│   │
│   ├── controllers/
│   │   ├── userAuthent.js
│   │   │   └── Account creation, authentication, cookie setting, token blocklisting, profile updates,
│   │   │       global leaderboards, user searches, and notification reads.
│   │   ├── userProblem.js
│   │   │   └── Problem management: reference solution pre-validation, catalog queries,
│   │   │       workspace problem retrieval, and user solve history.
│   │   ├── userSubmission.js
│   │   │   └── Code execution runner, sandbox submission evaluation, contest/practice scoring,
│   │   │       and gamification updates.
│   │   ├── contestController.js
│   │   │   └── Contest configuration, problem attachment, registrations, anti-cheat standings
│   │   │       concealment, and leaderboard aggregations.
│   │   ├── hackathonController.js
│   │   │   └── Hackathon lifecycle, team formation, invite code joining, project submissions,
│   │   │       and multi-judge scoring.
│   │   └── SolveDoubt.js
│   │       └── Chaitanya AI streaming assistant using Google Gemini with chunked transfer encoding.
│   │
│   └── routes/
│       ├── userAuth.js
│       │   └── API route definitions for authentication, profile management, and global leaderboards.
│       ├── problemCreator.js
│       │   └── API route definitions for problem creation, editing, deletion, and catalog queries.
│       ├── submit.js
│       │   └── API route definitions for rate-limited submissions and interactive playground runs.
│       ├── contestRouter.js
│       │   └── API route definitions for contest management, registrations, and leaderboards.
│       ├── hackathonRouter.js
│       │   └── API route definitions for hackathon management, teams, submissions, and judging.
│       └── aiChattingRouter.js
│           └── API route definition for Chaitanya AI real-time streaming mentorship.
```

---

## 7. Complete API Specification Catalog

### Authentication & User Accounts (`/user`)

| HTTP Method | Route Path | Authorization Tier | Functional Objective |
| :--- | :--- | :--- | :--- |
| `POST` | `/user/register` | Public | Registers a new user account with validated credentials and sets an auth cookie. |
| `POST` | `/user/login` | Public | Validates credentials, checks streak freshness, sets a 7-day auth cookie. |
| `POST` | `/user/logout` | Authenticated User | Writes token to Redis blocklist with TTL matching remaining lifetime and clears cookie. |
| `POST` | `/user/admin/register`| Administrator | Registers an administrative user with elevated permissions. |
| `PATCH`| `/user/profile/update`| Authenticated User | Updates allowed user profile fields. |
| `POST` | `/user/profile` | Authenticated User | Deletes user account and cascade-purges associated submissions. |
| `GET`  | `/user/leaderboard` | Public | Retrieves global rankings for top 50 users sorted by total points. |
| `POST` | `/user/mark-read` | Authenticated User | Marks all notifications as read. |
| `GET`  | `/user/search` | Administrator | Performs case-insensitive search across user names and emails. |
| `GET`  | `/user/check` | Authenticated User | Validates active session and returns refreshed profile and gamification state. |

---

### Problem Repository (`/problem`)

| HTTP Method | Route Path | Authorization Tier | Functional Objective |
| :--- | :--- | :--- | :--- |
| `POST` | `/problem/create` | Administrator | Verifies reference solutions in sandbox, then commits new problem. |
| `PATCH`| `/problem/update/:id` | Administrator | Re-verifies reference solutions against updated test cases and updates problem. |
| `DELETE`| `/problem/delete/:id` | Administrator | Removes problem, decrements user points, and clears contest references. |
| `GET`  | `/problem/problemById/:id` | Authenticated User | Returns full problem specification for the workspace (hiding test solutions). |
| `GET`  | `/problem/getAllProblems` | Authenticated User | Returns catalog of problems with lightweight metadata (excluding test suites). |
| `GET`  | `/problem/problemsSolvedByUser`| Authenticated User | Lists all problems solved by the requesting user. |
| `GET`  | `/problem/submittedProblem/:pid`| Authenticated User | Retrieves user's submission history for a given problem. |

---

### Code Evaluation (`/submission`)

| HTTP Method | Route Path | Authorization Tier | Rate Limit Policy | Functional Objective |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/submission/submit/:id` | Authenticated User | 10-Second Cooldown | Runs code against hidden test cases, updates streaks, points, and badges. |
| `POST` | `/submission/run/:id` | Authenticated User | None | Executes code against visible test cases or custom input without scoring. |

---

### Contest Operations (`/contest`)

| HTTP Method | Route Path | Authorization Tier | Functional Objective |
| :--- | :--- | :--- | :--- |
| `POST` | `/contest/createContest` | Administrator | Configures a new contest with timeframe, privacy flags, and optional password. |
| `PATCH`| `/contest/update/:id` | Administrator | Updates contest title, timeframe, or description. |
| `DELETE`| `/contest/delete/:id` | Administrator | Deletes contest and cascade-cleans associated submissions. |
| `PATCH`| `/contest/add-problem/:id` | Administrator | Links a problem with contest-specific point overrides. |
| `PATCH`| `/contest/remove-problem/:id` | Administrator | Unlinks a problem from the contest. |
| `GET`  | `/contest/getAllContests` | Authenticated User | Lists all contests sorted by start time descending. |
| `GET`  | `/contest/getContestById/:id` | Authenticated User | Fetches contest details (strictly hiding test case secrets). |
| `POST` | `/contest/register/:id` | Authenticated User | Registers the requesting user for the contest. |
| `GET`  | `/contest/myContests` | Authenticated User | Lists all contests the requesting user is registered for. |
| `GET`  | `/contest/leaderboard/:id` | Authenticated User | Aggregates contest standings (hidden with HTTP 403 until contest concludes). |
| `GET`  | `/contest/my-submissions/:id` | Authenticated User | Returns user's submissions made within the contest. |

---

### Hackathon Management (`/hackathon`)

| HTTP Method | Route Path | Authorization Tier | Functional Objective |
| :--- | :--- | :--- | :--- |
| `POST` | `/hackathon/create` | Administrator | Creates hackathon with slug generation, tracks, team limits, and schedule. |
| `PATCH`| `/hackathon/update/:id` | Administrator | Updates hackathon dates, guidelines, or tracks. |
| `DELETE`| `/hackathon/delete/:id` | Administrator | Deletes hackathon, teams, and submitted projects. |
| `PATCH`| `/hackathon/add-judge/:id` | Administrator | Authorizes a user to score hackathon projects. |
| `GET`  | `/hackathon/all` | Authenticated User | Catalogs all hackathons with judge panels and schedules. |
| `GET`  | `/hackathon/get/:id` | Authenticated User | Retrieves hackathon details including rules and tracks. |
| `POST` | `/hackathon/register/:id` | Authenticated User | Registers participant before registration deadline. |
| `POST` | `/hackathon/team/create/:hackathonId` | Authenticated User | Forms a team, assigns leader, and generates a 6-character hex invite code. |
| `POST` | `/hackathon/team/join` | Authenticated User | Joins an existing team via invite code (verifying team size limits). |
| `GET`  | `/hackathon/team/:teamId` | Authenticated User | Retrieves team roster and leader information. |
| `POST` | `/hackathon/team/leave/:teamId` | Authenticated User | Allows member to leave team (prohibited for team leader). |
| `GET`  | `/hackathon/team/my-team/:hackathonId` | Authenticated User | Retrieves current user's team for a hackathon. |
| `POST` | `/hackathon/submit/:hackathonId` | Authenticated User | Upserts project submission (repository, demo, video, tech stack). |
| `GET`  | `/hackathon/my-submission/:hackathonId` | Authenticated User | Retrieves current team's project submission. |
| `POST` | `/hackathon/score/:submissionId` | Admin / Judge | Scores project across Innovation, Technical Complexity, and UI (1–10). |
| `GET`  | `/hackathon/leaderboard/:hackathonId` | Authenticated User | Computes and displays ranked team leaderboard from judge score averages. |

---

### AI Doubt Solver (`/ai`)

| HTTP Method | Route Path | Authorization Tier | Response Format | Functional Objective |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/ai/chat` | Authenticated User | Chunked Text Stream | Streams real-time Socratic coaching, complexity analyses, and dry runs. |

---

## 8. Configuration Parameters & Operational Setup

### Configuration Parameters

All system configurations are managed via environment variables. Do not hardcode or commit actual secrets:

| Variable Name | Description | Sensitivity Level | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | Network port for the Express application. | Public Config | Defines the listening port for incoming HTTP traffic. |
| `DB_CONNECT_STRING` | MongoDB connection URI string. | Critical Secret | Provides database connectivity, authentication, and database targeting. |
| `REDIS_HOST` | Hostname or IP address of the Redis server. | Internal Config | Locates the Redis caching and rate-limiting instance. |
| `REDIS_PORT` | Port number of the Redis server. | Internal Config | Specifies the network port for Redis socket communication. |
| `REDIS_PASS` | Authentication password for Redis. | Critical Secret | Authenticates connections to secured Redis clusters. |
| `JWT_SECRET_KEY` | Cryptographic secret for signing JWTs. | Critical Secret | Signs and validates session token integrity. Use a high-entropy string. |
| `JUDGE0_KEY` | RapidAPI credential for Judge0 CE. | Critical Secret | Authenticates batch compilation requests against the Judge0 API. |
| `GEMINI_API_KEY` | Google Gemini API key. | Critical Secret | Authorizes streaming generative AI requests for Chaitanya AI. |

---

### Operational Lifecycle

#### 1. Dependency Installation
```bash
npm install
```

#### 2. Local Development Server
Starts the server with hot-reloading via `nodemon`:
```bash
npm run dev
```

#### 3. Production Deployment
Starts the server directly via Node.js runtime:
```bash
npm start
```

Upon initialization, the application connects to MongoDB and Redis concurrently before listening for incoming connections on the configured port.
