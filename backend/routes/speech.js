// Live speech-to-text (Deepgram).
// The real API key stays on this server. The browser only gets a temporary token that
// works for 30 seconds, which is enough to open the live connection.
const express = require("express");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();

router.post("/", authenticate, authorize("Sales"), async (req, res) => {
    const key = (process.env.DEEPGRAM_API_KEY || "").trim();
    if (!key) {
        return res.status(503).json({ success: false, message: "Deepgram API key is missing. Add DEEPGRAM_API_KEY to the backend settings." });
    }

    try {
        const answer = await fetch("https://api.deepgram.com/v1/auth/grant", {
            method: "POST",
            headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify({ ttl_seconds: 30 }),
            signal: AbortSignal.timeout(10000)
        });
        const data = await answer.json().catch(() => ({}));

        if (!answer.ok || !data.access_token) {
            console.error("Deepgram token error:", answer.status, data.err_code || data.category || data.err_msg || data.message || "");
            const message =
                answer.status === 401 ? "The Deepgram API key is wrong. Check DEEPGRAM_API_KEY."
                : answer.status === 403 ? "The Deepgram API key needs the Member role. Create a new key with that role."
                : answer.status === 402 ? "The Deepgram free credit is finished."
                : "Live transcript is not available right now. Please try again.";
            return res.status(503).json({ success: false, message });
        }

        res.json({ success: true, token: data.access_token });
    } catch (error) {
        console.error("Deepgram token error:", error.message);
        res.status(503).json({ success: false, message: "Could not reach Deepgram. Please try again." });
    }
});

module.exports = router;