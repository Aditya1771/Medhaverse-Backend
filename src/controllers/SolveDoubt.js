const { GoogleGenAI } = require("@google/genai");
const redisClient = require("../config/redis");

// Singleton client instance across requests
let aiClientInstance = null;
const getAiClient = () => {
    if (!aiClientInstance && process.env.GEMINI_API_KEY) {
        aiClientInstance = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    }
    return aiClientInstance;
};

const SolveDoubt = async (req, res) => {
    const userId = req.user?._id;

    try {
        const { messages, title, description, startCode, testCases } = req.body;

        if (!messages || !Array.isArray(messages) || messages.length === 0) {
            return res.status(400).json({ message: "Messages payload is required" });
        }

        // --- RATE LIMITING: Token Bucket / Counter in Redis (15 requests/min per user) ---
        if (userId && redisClient && redisClient.isOpen) {
            try {
                const rateKey = `ai_rate:${userId}`;
                const requests = await redisClient.incr(rateKey);
                if (requests === 1) {
                    await redisClient.expire(rateKey, 60);
                }
                if (requests > 15) {
                    const ttl = await redisClient.ttl(rateKey);
                    return res.status(429).json({
                        message: `AI rate limit reached. Please wait ${ttl > 0 ? ttl : 60}s before asking another question.`,
                        retryAfter: ttl > 0 ? ttl : 60
                    });
                }
            } catch (rateErr) {
                console.warn("[AI RateLimiter Warning]:", rateErr.message);
            }
        }

        const ai = getAiClient();
        if (!ai) {
            return res.status(503).json({ message: "AI Assistant is currently unavailable (Missing API key)" });
        }

        // Set headers for streaming text
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Transfer-Encoding', 'chunked');

        // Track if client disconnects early
        let clientDisconnected = false;
        req.on('close', () => {
            clientDisconnected = true;
        });

        const response = await ai.models.generateContentStream({
            model: "gemini-2.5-flash",
            contents: messages,
            config: {
                temperature: 0.2,
                maxOutputTokens: 2048,
                systemInstruction: `
Your name is **Chaitanya AI**, an elite Competitive Programming Coach. 
Context: Solving "${title || "DSA Problem"}".
Description: ${description || "N/A"}
Test Cases: ${testCases || "N/A"}
User Workspace: ${startCode || "N/A"}

### 🚩 OPERATIONAL PROTOCOLS:
1. **Socratic Mentorship**: If the user is struggling, don't just dump code. Ask: "What is the bottleneck here?" or "Can we optimize the nested loop?"
2. **Strict Formatting**: 
   - Use **Bold** for variables.
   - Use LaTeX for complexities: $O(N \\log N)$ (Always wrap in single dollar signs).
   - Use ASCII diagrams for pointer movements/data structure visualization.
3. **Language Locking**: Your code MUST match the language in the User Workspace (${(startCode && startCode.includes('public class')) ? 'Java' : 'C++/Python'}).
4. **Code Structure**: Every full code solution must include:
   - 💡 Strategy summary.
   - 💻 Heavily commented, clean code.
   - 📊 Space/Time complexity in LaTeX.
   - 🔍 A brief dry-run of a small test case.

### 🚫 GUARDRAILS:
- ONLY answer DSA/Coding questions. Redirect other topics to the current problem.
- Never use filler phrases like "Sure, I can help with that." Get straight to the technical insight.
`
            }
        });

        for await (const chunk of response) {
            if (clientDisconnected) break;
            if (chunk.text) {
                res.write(chunk.text);
            }
        }

        if (!clientDisconnected) {
            res.end();
        }
    } catch (err) {
        console.error("[SolveDoubt Error]:", err.message);

        if (!res.headersSent) {
            return res.status(500).json({ message: "Failed to generate AI response", error: err.message });
        } else {
            res.end();
        }
    }
};

module.exports = SolveDoubt;
