// backend/routes/dailyLimit.js
// Mounted at /api/daily-limit. Any signed-in user (rep or manager) can read the daily call
// limit of every rep: normally `threshold` (30), and 2 x threshold for a rep who is covering
// an absent rep.

const express = require("express");
const prisma = require("../prismaClient");
const { authenticate } = require("../middleware/auth");
const { makeRepo } = require("../services/allocationRepo");
const svc = require("../services/allocationService");

const router = express.Router();
const repo = makeRepo(prisma);

router.get("/", authenticate, async (req, res) => {
    try {
        res.json(await svc.getDailyLimits(repo));
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Server error" });
    }
});

module.exports = router;
