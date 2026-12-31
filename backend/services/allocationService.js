// backend/services/allocationService.js
//
// Orchestrates allocation. All database access goes through a `repo`
// (see allocationRepo.js) so the same code is unit-tested with an in-memory repo.
// Every public function runs inside ONE transaction that first takes a global
// allocation lock, so two runs / a run and a manual edit can never interleave.

const { planAllocation, priorityOf, repCapacity, productHolders, INELIGIBLE_STATUSES, DEFAULT_THRESHOLD } = require("./allocationPlanner");
const { PRODUCT_ROUTES } = require("../config/productRoutes");
class AllocationError extends Error {
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

const MAX_BULK = 500;

function cleanReason(reason, required = true) {
    const r = String(reason ?? "").trim();
    if (required && !r) throw new AllocationError(400, "REASON_REQUIRED", "A reason is required for this change.");
    return r.slice(0, 500) || null;
}

function cleanIds(ids) {
    if (!Array.isArray(ids) || !ids.length) {
        throw new AllocationError(400, "NO_CUSTOMERS", "Select at least one customer.");
    }
    const unique = [...new Set(ids.map(String))];
    if (unique.length > MAX_BULK) {
        throw new AllocationError(400, "TOO_MANY", `At most ${MAX_BULK} customers per request.`);
    }
    return unique;
}

// Everything the planner / manager screens need, read inside the transaction.
async function loadContext(tx, today) {
    const [setting, repUsers, onLeaveIds, rows, callbackIds] = await Promise.all([
        tx.getSetting(),
        tx.getReps(),
        tx.getRepsOnLeave(today),
        tx.getCustomers(),
        tx.getCallbackCustomerIds()
    ]);

    const reps = repUsers.map((r) => r.id);
    const onLeave = new Set(onLeaveIds);
    const availableReps = reps.filter((r) => !onLeave.has(r));
    const customers = rows.map((c) => ({ ...c, isCallback: callbackIds.has(c.id) }));

    return { setting, repUsers, reps, onLeave, availableReps, customers };
}

// A customer who is finished (sold / not interested / closed ...) no longer needs a call.
function isFinished(c) {
    return INELIGIBLE_STATUSES.has(String(c.status || "").trim().toLowerCase());
}

// Customers a rep still has to work on (their daily call list size).
function activeLoad(customers, repId) {
    return customers.filter((c) => c.assignedTo === repId && !isFinished(c)).length;
}

// Manual changes follow the product rule too: Loan 1<->4, Card 2<->3, Fixed Deposit 3<->4.
function assertHandlesProduct(ctx, customers, repId) {
    const wrong = customers.filter((c) => !productHolders(c, ctx.reps, PRODUCT_ROUTES).includes(repId));
    if (!wrong.length) return;
    const nameOf = (id) => ctx.repUsers.find((r) => r.id === id)?.name || id;
    const allowed = productHolders(wrong[0], ctx.reps, PRODUCT_ROUTES).map(nameOf).join(" or ");
    throw new AllocationError(
        409, "PRODUCT_MISMATCH",
        `${nameOf(repId)} does not handle ${wrong[0].product}. This customer can only be with ${allowed || "a representative who handles it"}.`,
        { ids: wrong.map((c) => c.id), repId }
    );
}

function toDay(now) {
    const d = new Date(now);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------------------------------------------------------------------------
// Automatic allocation (daily / scheduled / leave-approved)
// ---------------------------------------------------------------------------
async function runAllocation(repo, { trigger = "manual-run", actorId = null, dryRun = false, now = new Date() } = {}) {
    return repo.transaction(async (tx) => {
        await tx.lockAllocation();
        const ctx = await loadContext(tx, toDay(now));

        const plan = planAllocation({
            customers: ctx.customers,
            reps: ctx.reps,
            availableReps: ctx.availableReps,
            threshold: ctx.setting.threshold,
                        previousAvailable: ctx.setting.lastAvailableReps,
            previousKnown: ctx.setting.lastKnownReps,
            routes: PRODUCT_ROUTES
        });

        if (!dryRun) {
            if (plan.moves.length) {
                await tx.moveCustomers(plan.moves, {
                    override: null,          // automatic runs never get an override
                    actorId,
                    trigger,
                    isManual: false
                });
            }
                        await tx.saveSetting({ lastAvailableReps: plan.available, lastKnownReps: ctx.reps, lastRunAt: now });
        }

        return {
            dryRun,
            trigger,
            threshold: plan.threshold,
            availableReps: plan.available,
            onLeaveReps: [...ctx.onLeave],
            transition: plan.transition,
            moved: plan.moves.length,
            moves: plan.moves,
            summary: plan.summary
        };
    });
}

// ---------------------------------------------------------------------------
// Manager: manual transfer / edit (with optional lock)
// ---------------------------------------------------------------------------
//
// When the chosen rep would go over the daily limit (30), nothing is refused. The rep's own
// customers and the newly chosen ones are ranked together by propensity and only the best 30
// stay. The rest of the rep's customers go back to "Not assigned"; a chosen customer that is
// not in the best 30 simply stays where it was.
// Returns null when there is enough room and no ranking is needed.
function rankForLimit({ customers, ids, target, limit }) {
    const chosen = new Set(ids);
    const mine = customers.filter((c) => c.assignedTo === target && !isFinished(c));
    const incoming = customers.filter((c) => chosen.has(c.id) && (c.assignedTo || null) !== target && !isFinished(c));
    if (!incoming.length || mine.length + incoming.length <= limit) return null;

    // Customers with an open callback never leave their rep, so they always keep their place.
    const fixed = mine.filter((c) => c.isCallback);
    const ranked = [...mine.filter((c) => !c.isCallback), ...incoming].sort((a, b) =>
        (Number(b.score) || 0) - (Number(a.score) || 0) ||
        Number(chosen.has(b.id)) - Number(chosen.has(a.id)) ||      // same score: the manager's choice wins
        new Date(a.createdAt || 0) - new Date(b.createdAt || 0) ||
        String(a.id).localeCompare(String(b.id))
    );
    const kept = new Set(ranked.slice(0, Math.max(0, limit - fixed.length)).map((c) => c.id));
    return {
        compared: mine.length + incoming.length,
        released: mine.filter((c) => !c.isCallback && !kept.has(c.id)),
        notAdded: incoming.filter((c) => !kept.has(c.id))
    };
}

const brief = (c) => ({ id: c.id, name: c.name, score: Number(c.score) || 0 });

// preview = true: work everything out and return it, but change nothing.
async function transferCustomers(repo, { customerIds, toRepId = null, reason, lock, actorId, preview = false, now = new Date() }) {
    let ids = cleanIds(customerIds);
    const why = cleanReason(reason);
    const target = toRepId ? String(toRepId) : null;
    const finalLock = typeof lock === "boolean" ? lock : Boolean(target);

    return repo.transaction(async (tx) => {
        await tx.lockAllocation();
        const ctx = await loadContext(tx, toDay(now));
        const byId = new Map(ctx.customers.map((c) => [c.id, c]));

        const missing = ids.filter((id) => !byId.has(id));
        if (missing.length) throw new AllocationError(404, "CUSTOMER_NOT_FOUND", "Some customers were not found.", { ids: missing });

        // Callback customers can never be changed through this endpoint (bulk or single).
        const callbacks = ids.filter((id) => byId.get(id).isCallback);
        if (callbacks.length) {
            throw new AllocationError(
                409, "CALLBACK_PROTECTED",
                "Callback customers stay with their original rep and cannot be transferred here.",
                { ids: callbacks }
            );
        }

        let limit = null;
        let ranking = null;
        if (target) {
            if (!ctx.reps.includes(target)) throw new AllocationError(400, "INVALID_REP", "Unknown sales representative.");
            if (ctx.onLeave.has(target)) throw new AllocationError(409, "REP_ON_LEAVE", "That representative is on approved leave today.");
            assertHandlesProduct(ctx, ids.map((id) => byId.get(id)).filter((c) => (c.assignedTo || null) !== target), target);

            // Daily limit: a rep never has more than `threshold` customers (30), also when a
            // teammate is on leave. Over the limit, only the best 30 by propensity stay.
            limit = repCapacity({ reps: ctx.reps, availableReps: ctx.availableReps, threshold: ctx.setting.threshold });
            ranking = rankForLimit({ customers: ctx.customers, ids, target, limit });
        }

        // Take the customers who did not make the best 30 out of this change.
        const released = ranking?.released || [];
        const notAdded = ranking?.notAdded || [];
        const out = new Set([...released, ...notAdded].map((c) => c.id));
        ids = ids.filter((id) => !out.has(id));

        const result = {
            limit,
            compared: ranking?.compared ?? null,
            added: ids.map((id) => byId.get(id)).filter((c) => (c.assignedTo || null) !== target).map(brief),
            released: released.map(brief),
            notAdded: notAdded.map(brief)
        };
        if (preview) return { preview: true, moved: result.added.length, ...result };

        if (released.length) {
            const text = `Outside the best ${limit} by propensity after a manager change, moved to Not assigned`;
            await tx.moveCustomers(
                released.map((c) => ({ customerId: c.id, from: target, to: null, reason: text })),
                { override: "manual", actorId, trigger: "manager-transfer-ranked", isManual: true, details: { locked: false } }
            );
            // Unlock them, otherwise the automatic allocation could never assign them again.
            const locked = released.filter((c) => c.isLocked).map((c) => c.id);
            if (locked.length) await tx.setLock(locked, false, { actorId, reason: text, now });
        }

        const moves = [];
        const lockOnly = [];
        for (const id of ids) {
            const c = byId.get(id);
            const from = c.assignedTo || null;
            if (from !== target) moves.push({ customerId: id, from, to: target, reason: why });
            else if (Boolean(c.isLocked) !== finalLock) lockOnly.push(id);
        }

        if (moves.length) {
            await tx.moveCustomers(moves, {
                override: "manual", actorId, trigger: "manager-transfer", isManual: true,
                details: { locked: finalLock }
            });
        }

        // Apply the requested final lock state to every selected customer.
        const lockChanges = ids.filter((id) => Boolean(byId.get(id).isLocked) !== finalLock);
        if (lockChanges.length) {
            await tx.setLock(lockChanges, finalLock, { actorId, reason: why, now });
        }
        if (lockOnly.length) {
            await tx.writeHistory(lockOnly.map((id) => ({
                customerId: id, from: byId.get(id).assignedTo || null, to: byId.get(id).assignedTo || null,
                reason: why, trigger: finalLock ? "manager-lock" : "manager-unlock",
                isManual: true, actorId, details: { locked: finalLock }
            })));
        }

        return { moved: moves.length, lockChanged: lockChanges.length, locked: finalLock, ...result };
    });
}

async function setLocks(repo, { customerIds, locked, reason, actorId, now = new Date() }) {
    const ids = cleanIds(customerIds);
    const why = cleanReason(reason);
    const want = Boolean(locked);

    return repo.transaction(async (tx) => {
        await tx.lockAllocation();
        const ctx = await loadContext(tx, toDay(now));
        const byId = new Map(ctx.customers.map((c) => [c.id, c]));

        const missing = ids.filter((id) => !byId.has(id));
        if (missing.length) throw new AllocationError(404, "CUSTOMER_NOT_FOUND", "Some customers were not found.", { ids: missing });

        const skipped = [];
        const change = [];
        for (const id of ids) {
            const c = byId.get(id);
            if (c.isCallback) skipped.push({ id, reason: "Callback customers are already protected" });
            else if (Boolean(c.isLocked) === want) skipped.push({ id, reason: want ? "Already locked" : "Not locked" });
            else change.push(id);
        }

        if (change.length) {
            await tx.setLock(change, want, { actorId, reason: why, now });
            await tx.writeHistory(change.map((id) => ({
                customerId: id, from: byId.get(id).assignedTo || null, to: byId.get(id).assignedTo || null,
                reason: why, trigger: want ? "manager-lock" : "manager-unlock",
                isManual: true, actorId, details: { locked: want }
            })));
        }
        return { updated: change.length, skipped };
    });
}

// ---------------------------------------------------------------------------
// Manager: threshold
// ---------------------------------------------------------------------------
async function setThreshold(repo, { threshold, actorId, reason }) {
    const n = Number(threshold);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
        throw new AllocationError(400, "INVALID_THRESHOLD", "Threshold must be a whole number from 1 to 500.");
    }
    return repo.transaction(async (tx) => {
        await tx.lockAllocation();
        const before = (await tx.getSetting()).threshold;
        await tx.saveSetting({ threshold: n, updatedById: actorId });
        await tx.writeActivity({
            userId: actorId,
            action: "allocation.threshold.change",
            entityType: "AllocationSetting",
            entityId: "default",
            details: { from: before, to: n, reason: cleanReason(reason, false) }
        });
        return { threshold: n, previous: before };
    });
}

// ---------------------------------------------------------------------------
// Manager-approved callback reassignment (the ONLY way a callback owner changes)
// ---------------------------------------------------------------------------
async function reassignCallback(repo, { customerId, toRepId, requestId, reason, actorId, now = new Date(), preview = false }) {
    const why = cleanReason(reason);
    if (!customerId || !toRepId) throw new AllocationError(400, "MISSING_FIELDS", "customerId and toRepId are required.");
    if (!requestId) throw new AllocationError(400, "REQUEST_REQUIRED", "A callback reassignment request is required.");

    return repo.transaction(async (tx) => {
        await tx.lockAllocation();
        const request = await tx.getRequest(String(requestId));
        if (!request || request.requestType !== "Callback Reassignment") {
            throw new AllocationError(404, "REQUEST_NOT_FOUND", "Callback reassignment request not found.");
        }
        if (request.status !== "Pending") {
            throw new AllocationError(409, "REQUEST_DECIDED", "This request has already been decided.");
        }
        if (request.customerId && request.customerId !== String(customerId)) {
            throw new AllocationError(400, "REQUEST_MISMATCH", "The request belongs to a different customer.");
        }

        const ctx = await loadContext(tx, toDay(now));
        const c = ctx.customers.find((x) => x.id === String(customerId));
        if (!c) throw new AllocationError(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
        if (!ctx.reps.includes(toRepId)) throw new AllocationError(400, "INVALID_REP", "Unknown sales representative.");
        if (ctx.onLeave.has(toRepId)) throw new AllocationError(409, "REP_ON_LEAVE", "That representative is on approved leave today.");
        if ((c.assignedTo || null) === toRepId) throw new AllocationError(400, "SAME_REP", "Choose a different sales representative.");
        assertHandlesProduct(ctx, [c], toRepId);
        let ranking = null;
        let limit = null;
        if (!isFinished(c)) {
            // Same rule as the manager's "Change representative": when the rep already has
            // their full list, the callback customer and the rep's customers are ranked by
            // propensity score and only the best ones stay. Callback customers never leave.
            limit = repCapacity({ reps: ctx.reps, availableReps: ctx.availableReps, threshold: ctx.setting.threshold });
            ranking = rankForLimit({ customers: ctx.customers, ids: [c.id], target: toRepId, limit });
            if (!preview && ranking && ranking.notAdded.some((x) => x.id === c.id)) {
                const repName = ctx.repUsers.find((r) => r.id === toRepId)?.name || toRepId;
                throw new AllocationError(
                    409, "SCORE_TOO_LOW",
                    `${repName} already has ${limit} customers with higher propensity scores, so this customer cannot be added. Choose another representative.`,
                    { limit, score: Number(c.score) || 0 }
                );
            }
            const released = ranking?.released || [];
            if (released.length && !preview) {
                const text = `Outside the best ${limit} by propensity after a callback reassignment, moved to Not assigned`;
                await tx.moveCustomers(
                    released.map((x) => ({ customerId: x.id, from: toRepId, to: null, reason: text })),
                    { override: "callback", actorId, trigger: "manager-callback-ranked", isManual: true, details: { requestId: String(requestId) } }
                );
                // Unlock them, otherwise the automatic allocation could never assign them again.
                const locked = released.filter((x) => x.isLocked).map((x) => x.id);
                if (locked.length) await tx.setLock(locked, false, { actorId, reason: text, now });
            }
        }
        if (preview) {
            // Same answer as the "Change representative" window. Nothing is changed.
            return {
                preview: true, limit, compared: ranking?.compared ?? null,
                added: [brief(c)],
                released: (ranking?.released || []).map(brief),
                notAdded: (ranking?.notAdded || []).map(brief)
            };
        }
        await tx.moveCustomers(
            [{ customerId: c.id, from: c.assignedTo || null, to: toRepId, reason: why }],
            { override: "callback", actorId, trigger: "manager-callback-reassignment", isManual: true, details: { requestId: String(requestId) } }
        );
        return { moved: 1 };
    });
}

// ---------------------------------------------------------------------------
// Read models for the Manager screen
// ---------------------------------------------------------------------------
const shape = (c) => ({
    id: c.id,
    name: c.name,
    score: Number(c.score) || 0,
    priority: priorityOf(c.score),
    status: c.status,
    assignedTo: c.assignedTo || null,
    isLocked: Boolean(c.isLocked),
    lockReason: c.lockReason || null,
    isCallback: Boolean(c.isCallback)
});

// Daily call limit of every rep (readable by any signed-in user).
async function getDailyLimits(repo, { now = new Date() } = {}) {
    return repo.transaction(async (tx) => {
        const ctx = await loadContext(tx, toDay(now));
        const limit = repCapacity({ reps: ctx.reps, availableReps: ctx.availableReps, threshold: ctx.setting.threshold });
        return {
            threshold: ctx.setting.threshold,
            routes: PRODUCT_ROUTES, // which reps handle which product (used by the manager screens)
            reps: ctx.repUsers.map((r) => {
                const available = !ctx.onLeave.has(r.id);
                return {
                    id: r.id,
                    name: r.name,
                    available,
                    limit: available ? limit : 0,
                    // true = a teammate is on leave, so this rep's list is ranked from the combined pool
                    covering: available && ctx.onLeave.size > 0,
                    active: activeLoad(ctx.customers, r.id)
                };
            })
        };
    });
}

async function getOverview(repo, { now = new Date() } = {}) {
    return repo.transaction(async (tx) => {
        const ctx = await loadContext(tx, toDay(now));
        const count = (list) => ({
            total: list.length,
            high: list.filter((c) => priorityOf(c.score) === "HIGH").length,
            medium: list.filter((c) => priorityOf(c.score) === "MEDIUM").length,
            low: list.filter((c) => priorityOf(c.score) === "LOW").length,
            locked: list.filter((c) => c.isLocked).length,
            callback: list.filter((c) => c.isCallback).length
        });

        return {
            threshold: ctx.setting.threshold,
            defaultThreshold: DEFAULT_THRESHOLD,
            lastRunAt: ctx.setting.lastRunAt || null,
            reps: ctx.repUsers.map((r) => ({
                id: r.id,
                name: r.name,
                available: !ctx.onLeave.has(r.id),
                ...count(ctx.customers.filter((c) => c.assignedTo === r.id))
            })),
            unallocated: count(ctx.customers.filter((c) => !c.assignedTo))
        };
    });
}

async function listCustomers(repo, { bucket, priority, q, limit = 100, offset = 0, now = new Date() }) {
    return repo.transaction(async (tx) => {
        const ctx = await loadContext(tx, toDay(now));
        let list = ctx.customers;
        if (bucket === "unallocated") list = list.filter((c) => !c.assignedTo);
        else if (bucket) list = list.filter((c) => c.assignedTo === bucket);
        if (priority) list = list.filter((c) => priorityOf(c.score) === String(priority).toUpperCase());
        if (q) {
            const needle = String(q).toLowerCase();
            list = list.filter((c) => String(c.name || "").toLowerCase().includes(needle) || c.id.toLowerCase().includes(needle));
        }
        list = [...list].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0) || a.id.localeCompare(b.id));
        const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
        const off = Math.max(Number(offset) || 0, 0);
        return { total: list.length, items: list.slice(off, off + lim).map(shape) };
    });
}

module.exports = {
    AllocationError,
    runAllocation,
    transferCustomers,
    setLocks,
    setThreshold,
    reassignCallback,
    getOverview,
    getDailyLimits,
    listCustomers
};