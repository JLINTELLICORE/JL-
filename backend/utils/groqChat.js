// One Groq question with a safety net.
// The gpt-oss models "think" before they answer, and the thinking is counted in max_tokens.
// With a small limit the answer can come back empty. So the limit is bigger here, and when an
// answer is empty or the free limit of a model is reached, the second model is asked.
const Groq = require("groq-sdk");

const MAIN = () => process.env.GROQ_MODEL || "openai/gpt-oss-20b";
const SECOND = () => process.env.GROQ_CHECK_MODEL || "openai/gpt-oss-120b";

async function groqChat({ messages, temperature, maxTokens = 2000, effort }) {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 1 });
    let lastError;

    for (const model of new Set([MAIN(), SECOND()])) {
        try {
            const completion = await groq.chat.completions.create({
                model,
                temperature,
                max_tokens: maxTokens,
                ...(effort && model.includes("gpt-oss") ? { reasoning_effort: effort } : {}),
                messages
            });
            const choice = completion.choices?.[0];
            const content = String(choice?.message?.content || "").trim();
            if (content) return content;
            lastError = new Error(`Empty AI answer from ${model} (${choice?.finish_reason || "no reason"})`);
        } catch (error) {
            lastError = error;
            if (error.status === 401) break; // wrong key: the second model cannot help
        }
        console.warn("Groq:", lastError.message);
    }

    throw lastError;
}

module.exports = { groqChat };