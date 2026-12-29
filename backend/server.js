require("dotenv").config();
const prisma = require("./prismaClient");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Groq = require("groq-sdk");


const app = express();

app.use(cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173"
}));
app.use("/api/customer-upload", express.json({ limit: "25mb" }));
app.use(express.json({ limit: "2mb" }));
// DATABASE API ROUTES
app.use("/api/auth", require("./routes/auth"));
app.use("/api/customers", require("./routes/customers"));
app.use("/api/followups", require("./routes/followups"));
app.use("/api/requests", require("./routes/requests"));
app.use("/api/pipelines", require("./routes/pipelines"));
app.use("/api/call-logs", require("./routes/callLogs"));
app.use("/api/ai-history", require("./routes/aiHistory"));
app.use("/api/allocations", require("./routes/allocations"));
app.use("/api/allocation-manager", require("./routes/allocationManager"));
app.use("/api/daily-limit", require("./routes/dailyLimit"));
app.use("/api/leave-requests", require("./routes/leaveRequests"));
app.use("/api/notifications", require("./routes/notifications"));
app.use("/api/activity-logs", require("./routes/activityLogs"));
app.use("/api/users", require("./routes/users"));
app.use("/api/upload-batches", require("./routes/uploadBatches"));
app.use("/api/customer-upload", require("./routes/customerUpload"));
app.use("/api/ai/speech-token", require("./routes/speech"));
app.use("/api/ai/call-notes", require("./routes/callNotes"));
// Kaggle dataset routes

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 24) {
    throw new Error("Set a JWT_SECRET of at least 24 characters in backend/.env");
}

const allowedRoles = [
    "Sales",
    "Manager",
    "Admin",
    "Super Admin"
];

// ======================================
// HEALTH CHECK
// ======================================

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "AI Sales CRM backend is running"
    });
});

// ======================================
// AUTHENTICATION (login and /me are in routes/auth.js)
// ======================================

const { authenticate: authenticateToken, authorize: authorizeRoles } = require("./middleware/auth");

// ======================================
// GROQ AI SALES ASSISTANT
// ======================================

app.post(
    "/api/ai/assistant",
    authenticateToken,
    authorizeRoles("Sales"),
    async (req, res) => {
        try {
            const {
                customer,
                conversation
            } = req.body;

            if (
                !customer ||
                typeof conversation !== "string" ||
                !conversation.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Customer and conversation are required"
                });
            }

            if (conversation.length > 12000) {
                return res.status(400).json({
                    success: false,
                    message: "Conversation is too long"
                });
            }

            if (!process.env.GROQ_API_KEY) {
                return res.status(503).json({
                    success: false,
                    message: "Groq API key is not configured"
                });
            }

            const groq = new Groq({
                apiKey: process.env.GROQ_API_KEY
            });

            const completion = await groq.chat.completions.create({
                model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",

                
                messages: [
    {
        role: "system",
        content: `
You are an expert AI Sales Conversation Coach for a banking CRM.

Your job is to guide a sales representative one sentence at a time.

Analyze the selected customer's actual details and conversation history.

Return ONLY valid JSON in this format:

{
    "suggestedLine": "One natural sentence the sales rep should say",
    "customerIntent": "Short interpretation of the customer's latest response",
    "coachingTip": "One short sales coaching tip",
    "nextPrompt": "A short instruction for the sales representative"
}

RULES:

1. Generate only the NEXT sentence for the sales representative.
2. Never generate a complete long conversation.
3. Use natural, polite and professional language.
4. Adapt your response to the customer's latest reply.
5. Handle objections empathetically.
6. Never invent interest rates, offers or financial guarantees.
7. Never pressure the customer.
8. If the customer is not interested, respect their decision.
9. Use the customer's actual information.
10. Keep all responses short.
11. Do not pretend to know what the customer will actually say.
12. Return JSON only. No Markdown.
        `
    },
    {
        role: "user",
        content: `
CUSTOMER DETAILS:
${JSON.stringify(customer)}

CONVERSATION HISTORY:
${conversation}

TASK:
Suggest the next appropriate sentence for the sales representative.
        `
    }
],

                temperature: 0.4,

                max_tokens: 700
});

            res.json({
                success: true,
                answer: completion.choices[0].message.content
            });

        } catch (error) {
            console.error("Groq error:", error.message);

            res.status(503).json({
                success: false,
                message: error.status === 429
                    ? "The free Groq limit is reached. Wait a minute and try again. If it continues, today's limit is finished."
                    : "AI service is temporarily unavailable"
            });
        }
    }
);

// ======================================
// INDEPENDENT CUSTOMER INTENT VERIFICATION AI
// ======================================

app.post(
    "/api/ai/intent-verification",
    authenticateToken,
    authorizeRoles("Sales", "Manager", "Admin", "Super Admin"),
    async (req, res) => {
        try {
            const { notes, savedOutcome } = req.body || {};

            const allowedOutcomes = [
                "Interested",
                "Not Interested",
                "Callback Requested",
                "Sale",
                "No Answer"
            ];

            if (!notes || typeof notes !== "string" || !notes.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Customer call notes are required."
                });
            }

            if (!allowedOutcomes.includes(savedOutcome)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid saved call outcome."
                });
            }

            if (!process.env.GROQ_API_KEY) {
                return res.status(503).json({
                    success: false,
                    message: "Groq API key is missing."
                });
            }

            // AI PREDICTS FROM CUSTOMER NOTES ONLY.
            // savedOutcome is deliberately NOT sent to the model.

            const groq = new Groq({
                apiKey: process.env.GROQ_API_KEY
            });

            const completion = await groq.chat.completions.create({
                model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
                temperature: 0.1,
                max_tokens: 350,
                messages: [
                    {
                        role: "system",
                        content: `
You are an independent customer intent analysis AI.

Analyze ONLY the customer's actual conversation
provided in the call notes.

Your task is to predict the customer's OVERALL INTENT.

Do not analyze product-specific requirements.
Do not use sales representative selections.
Do not assume information that is not present.

Choose exactly ONE category:

1. Interested
   Customer shows interest, asks questions,
   or wants more information.

2. Not Interested
   Customer clearly refuses or rejects the offer.

3. Callback Requested
   Customer explicitly asks to be contacted later.

4. Sale
   Customer clearly confirms or completes a purchase,
   application, or sale.

5. No Answer
   Notes explicitly state that the customer did not answer.

6. Insufficient Information
   Notes do not contain enough information.

Return JSON only:

{
  "predictedIntent": "Interested",
  "confidence": 90,
  "evidence": "Customer asked for more information",
  "reason": "Customer demonstrated interest"
}

Confidence must be between 0 and 100.
Never invent customer statements.
`
                    },
                    {
                        role: "user",
                        content: `CUSTOMER CONVERSATION:\n${notes.trim()}`
                    }
                ]
            });

            const raw =
                completion.choices?.[0]?.message?.content || "";

            const cleaned = raw
                .replace(/```json/gi, "")
                .replace(/```/g, "")
                .trim();

            const start = cleaned.indexOf("{");
            const end = cleaned.lastIndexOf("}");

            if (start < 0 || end < start) {
                throw new Error("Invalid AI response");
            }

            const prediction = JSON.parse(
                cleaned.slice(start, end + 1)
            );

            const validIntents = [
                "Interested",
                "Not Interested",
                "Callback Requested",
                "Sale",
                "No Answer",
                "Insufficient Information"
            ];

            if (!validIntents.includes(prediction.predictedIntent)) {
                throw new Error("Invalid predicted intent");
            }

            // Compare only AFTER independent prediction.

            const scoreEligible =
                prediction.predictedIntent !== "Insufficient Information";

            const matched =
                scoreEligible &&
                prediction.predictedIntent === savedOutcome;

            const comparison = !scoreEligible
                ? "Needs Review"
                : matched
                    ? "Match"
                    : "Mismatch";

            return res.json({
                success: true,
                predictedIntent: prediction.predictedIntent,
                savedOutcome,
                comparison,
                matched,
                scoreEligible,
                confidence: Math.max(
                    0,
                    Math.min(
                        100,
                        Number(prediction.confidence) || 0
                    )
                ),
                evidence: String(
                    prediction.evidence || ""
                ).slice(0, 500),
                reason: String(
                    prediction.reason || ""
                ).slice(0, 500),
                verifiedAt: new Date().toISOString()
            });

        } catch (error) {
            console.error(
                "Intent verification error:",
                error.message
            );

            return res.status(503).json({
                success: false,
                message: "Unable to verify customer intent. Please try again."
            });
        }
    }
);


// ======================================
// PROTECTED TEST ROUTES
// ======================================

app.get(
    "/api/sales/test",
    authenticateToken,
    authorizeRoles("Sales"),
    (req, res) => {
        res.json({
            success: true,
            message: "Sales representative access verified"
        });
    }
);

app.get(
    "/api/manager/test",
    authenticateToken,
    authorizeRoles("Manager"),
    (req, res) => {
        res.json({
            success: true,
            message: "Manager access verified"
        });
    }
);

app.get(
    "/api/admin/test",
    authenticateToken,
    authorizeRoles("Admin"),
    (req, res) => {
        res.json({
            success: true,
            message: "Admin access verified"
        });
    }
);

app.get(
    "/api/super-admin/test",
    authenticateToken,
    authorizeRoles("Super Admin"),
    (req, res) => {
        res.json({
            success: true,
            message: "Super Admin access verified"
        });
    }
);

// ======================================
// START SERVER
// ======================================

async function startServer() {

    app.listen(PORT, () => {
        console.log("--------------------------------");
        console.log("AI SALES CRM BACKEND RUNNING");
        console.log(`http://localhost:${PORT}`);
        console.log("--------------------------------");
        require("./services/allocationScheduler").startAllocationScheduler();
    });
}

startServer();