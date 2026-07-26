
const {GoogleGenAI} = require("@google/genai");

const SolveDoubt = async (req, res) => {
    try {

        const { messages,
             title,
             description,
             startCode,
             testCases } = req.body;
        const ai = new GoogleGenAI({apiKey: process.env.GEMINI_API_KEY});

          // 2. Set headers for streaming text
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Transfer-Encoding', 'chunked');


        async function main() {
            const response = await ai.models.generateContentStream({
            model: "gemini-2.5-flash",
            contents:messages,
            config: {
                temperature: 0.2,
                maxOutputTokens: 2048,
               systemInstruction: `
Your name is **Chaitanya AI**, an elite Competitive Programming Coach. 
Context: Solving "${title}".
Description: ${description}
Test Cases: ${testCases}
User Workspace: ${startCode}

### 🚩 OPERATIONAL PROTOCOLS:
1. **Socratic Mentorship**: If the user is struggling, don't just dump code. Ask: "What is the bottleneck here?" or "Can we optimize the nested loop?"
2. **Strict Formatting**: 
   - Use **Bold** for variables.
   - Use LaTeX for complexities: $O(N \log N)$ (Always wrap in single dollar signs).
   - Use ASCII diagrams for pointer movements/data structure visualization.
3. **Language Locking**: Your code MUST match the language in the User Workspace (${startCode.includes('public class') ? 'Java' : 'C++/Python'}).
4. **Code Structure**: Every full code solution must include:
   - 💡 Strategy summary.
   - 💻 Heavily commented, clean code.
   - 📊 Space/Time complexity in LaTeX.
   - 🔍 A brief dry-run of a small test case.

### 🚫 GUARDRAILS:
- ONLY answer DSA/Coding questions. Redirect other topics to the current problem.
- Never use filler phrases like "Sure, I can help with that." Get straight to the technical insight.
`},
            });
             for await (const chunk of response) {
            // res.status(200).json({ message: chunk.text });
            res.write(chunk.text);
             console.log(chunk.text);
             }
                res.end();
  }

        main();

        
    }
    catch (err) {
          console.error("Streaming Error:", err);
        
        // Only send 500 if headers haven't been sent yet
        if (!res.headersSent) {
            res.status(500).send("Internal Server Error");
        } else {
            res.end();
        }
    }
}

module.exports = SolveDoubt;