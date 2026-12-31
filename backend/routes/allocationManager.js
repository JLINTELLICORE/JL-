// backend/routes/allocationManager.js
// Manager allocation console API. Mounted at /api/allocation-manager.
// (The existing /api/allocations route still stores the allocation log for the browser sync.)

const express = require("express");
const prisma = require("../prismaClient");
const { authenticate, authorize } = require("../middleware/auth");
const { makeRepo } = require("../services/allocationRepo");
const svc = require("../services/allocationService");

const router = express.Router();
const repo = makeRepo(prisma);

router.use(authenticate, authorize("Manager", "Admin", "Super Admin"));

function fail(res, err) {
    if (err instanceof svc.AllocationError) {
        return res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
    }
    const msg = String(err && err.message);
    // Raised by the database ownership trigger if anything ever tries to bypass the rules.
    if (msg.includes("CALLBACK_PROTECTED")) {
        return res.status(409).json({ code: "CALLBACK_PROTECTED", message: "Callback customers cannot be reallocated." });
    }
    if (msg.includes("LOCKED_PROTECTED")) {
        return res.status(409).json({ code: "LOCKED_PROTECTED", message: "Locked customers cannot be reallocated automatically." });
    }
    if (err && err.code === "CONCURRENT_CHANGE") {
        return res.status(409).json({ code: "CONCURRENT_CHANGE", message: err.message });
    }
    console.error(err);
    res.status(500).json({ message: "Server error" });
}

const wrap = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (err) { fail(res, err); }
};

router.get("/overview", wrap(() => svc.getOverview(repo)));

router.get("/customers", wrap((req) =>
    svc.listCustomers(repo, {
        bucket: req.query.bucket,
        priority: req.query.priority,
        q: req.query.q,
        limit: req.query.limit,
        offset: req.query.offset
    })
));

router.get("/history", wrap((req) =>
    repo.getHistory({ limit: req.query.limit, offset: req.query.offset, customerId: req.query.customerId })
));

// Run the automatic allocation now (dryRun=true only previews the moves).
router.post("/run", wrap((req) =>
    svc.runAllocation(repo, {
        trigger: String(req.body?.trigger || "manager-run").slice(0, 40),
        actorId: req.user.id,
        dryRun: Boolean(req.body?.dryRun)
    })
));

router.put("/threshold", wrap(async (req) => {
    const result = await svc.setThreshold(repo, {
        threshold: req.body?.threshold,
        reason: req.body?.reason,
        actorId: req.user.id
    });
    if (req.body?.applyNow) {
        result.run = await svc.runAllocation(repo, { trigger: "threshold-change", actorId: req.user.id });
    }
    return result;
}));

router.post("/transfer", wrap((req) =>
    svc.transferCustomers(repo, {
        customerIds: req.body?.customerIds,
        toRepId: req.body?.toRepId || null,
        reason: req.body?.reason,
        lock: req.body?.lock,
        actorId: req.user.id
    })
));

// Same input as /transfer. Returns who would come in and who would leave, and changes nothing.
router.post("/transfer-preview", wrap((req) =>
    svc.transferCustomers(repo, {
        customerIds: req.body?.customerIds,
        toRepId: req.body?.toRepId || null,
        reason: "Preview",
        preview: true,
        actorId: req.user.id
    })
));

router.post("/lock", wrap((req) =>
    svc.setLocks(repo, {
        customerIds: req.body?.customerIds,
        locked: req.body?.locked,
        reason: req.body?.reason,
        actorId: req.user.id
    })
));

// The only path that may change a callback customer's owner: one customer, tied to an
// existing pending "Callback Reassignment" request, explicit manager action.
router.post("/callback-reassign", wrap((req) =>
    svc.reassignCallback(repo, {
        customerId: req.body?.customerId,
        toRepId: req.body?.toRepId,
        requestId: req.body?.requestId,
        reason: req.body?.reason,
        actorId: req.user.id
    })
));

// Preview for the approve window: who would come in and who would go back. Changes nothing.
router.post("/callback-reassign-preview", wrap((req) =>
    svc.reassignCallback(repo, {
        customerId: req.body?.customerId,
        toRepId: req.body?.toRepId,
        requestId: req.body?.requestId,
        reason: "Preview",
        actorId: req.user.id,
        preview: true
    })
));

module.exports = router;