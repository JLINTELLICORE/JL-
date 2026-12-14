// backend/services/allocationPlanner.js
//
// PURE allocation logic. No database, no clock, no randomness:
// the same input always produces the same plan, and running the plan's
// output through the planner again produces ZERO moves (idempotent).
//
// Customer shape expected by the planner:
//   { id, assignedTo: repId|null, score: number, status, isCallback, isLocked, createdAt }

const DEFAULT_THRESHOLD = 30;
const HIGH_SCORE = 75;
const MEDIUM_SCORE = 50;

// Customers in these statuses are finished; automatic allocation never touches them.
const INELIGIBLE_STATUSES = new Set([
    "closed", "completed", "converted", "won", "lost", "not interested", "do not call"
]);

function priorityOf(score) {
    const s = Number(score) || 0;
    if (s >= HIGH_SCORE) return "HIGH";
    if (s >= MEDIUM_SCORE) return "MEDIUM";
    return "LOW";
}

function isProtected(c) {
    return Boolean(c.isCallback) || Boolean(c.isLocked);
}

function isEligible(c) {
    return !isProtected(c) && !INELIGIBLE_STATUSES.has(String(c.status || "").trim().toLowerCase());
}

// Daily call limit of ONE available rep: always `threshold` (30), even when a teammate is
// on leave. A rep who is on leave has a limit of 0.
function repCapacity({ reps, availableReps, threshold = DEFAULT_THRESHOLD }) {
    const T = Math.max(0, Math.floor(Number(threshold)));
    const avail = reps.filter((r) => availableReps.includes(r));
    return avail.length ? T : 0;
}

function sameSet(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    const s = new Set(a);
    return b.every((x) => s.has(x));
}

/**
 * @param {object}   input
 * @param {object[]} input.customers
 * @param {string[]} input.reps               all REP ids, in priority order e.g. ["S001","S002"]
 * @param {string[]} input.availableReps      reps NOT on approved leave today
 * @param {number}   input.threshold          customers per available REP
 * @param {string[]|null} input.previousAvailable  availability used by the previous run (null = first run)
 */
function planAllocation({
    customers,
    reps,
    availableReps,
    threshold = DEFAULT_THRESHOLD,
    previousAvailable = null
}) {
    const T = Math.max(0, Math.floor(Number(threshold)));
    const avail = reps.filter((r) => availableReps.includes(r));
    const repSet = new Set(reps);

    // Customers owned by someone who is not one of the managed REPs are out of scope.
    const inScope = customers.filter((c) => !c.assignedTo || repSet.has(c.assignedTo));

    const protectedCustomers = inScope.filter(isProtected);
    const eligible = inScope.filter(isEligible);

    // Rank: highest propensity first. Ties: current owner is an available rep (stability),
    // then oldest customer, then id, so the order is fully deterministic.
    const rank = [...eligible].sort((a, b) => {
        const d = (Number(b.score) || 0) - (Number(a.score) || 0);
        if (d) return d;
        const ao = avail.includes(a.assignedTo) ? 0 : 1;
        const bo = avail.includes(b.assignedTo) ? 0 : 1;
        if (ao !== bo) return ao - bo;
        const at = new Date(a.createdAt || 0).getTime();
        const bt = new Date(b.createdAt || 0).getTime();
        if (at !== bt) return at - bt;
        return String(a.id).localeCompare(String(b.id));
    });

    // Every available rep gets at most `cap` (= threshold) customers per day.
    const cap = repCapacity({ reps, availableReps: avail, threshold: T });
    const selected = rank.slice(0, cap * avail.length);
    const transition = previousAvailable == null || !sameSet(previousAvailable, avail);

    // target owner for every eligible customer (null = unallocated pool)
    const target = new Map(eligible.map((c) => [c.id, null]));

    if (avail.length) {
        if (transition) {
            // Availability changed (or first run): strict ranking.
            // Top `cap` -> first available REP, next `cap` -> second available REP ...
            selected.forEach((c, i) => target.set(c.id, avail[Math.floor(i / cap)]));
        } else {
            // Stable day: nobody is moved unless they must be.
            const free = Object.fromEntries(avail.map((r) => [r, cap]));
            const placed = new Set();
            for (const c of selected) {
                if (avail.includes(c.assignedTo) && free[c.assignedTo] > 0) {
                    target.set(c.id, c.assignedTo);
                    free[c.assignedTo] -= 1;
                    placed.add(c.id);
                }
            }
            for (const c of selected) {
                if (placed.has(c.id)) continue;
                const rep = [...avail].sort((a, b) => free[b] - free[a] || avail.indexOf(a) - avail.indexOf(b))[0];
                target.set(c.id, rep);
                free[rep] -= 1;
            }
        }
    }

    const moves = [];
    for (const c of eligible) {
        const from = c.assignedTo || null;
        const to = target.get(c.id);
        if (from === to) continue;

        let reason;
        if (to === null) {
            reason = from && !avail.includes(from)
                ? `${from} on leave: not in top ${T} of combined pool, moved to unallocated`
                : `Below top ${T * avail.length} of ranked pool, moved to unallocated`;
        } else if (transition && from && !avail.includes(from)) {
            reason = `${from} on leave: combined pool ranked by propensity`;
        } else if (transition) {
            reason = "Availability changed: ranked allocation";
        } else {
            reason = "Propensity-based allocation";
        }
        moves.push({ customerId: c.id, from, to, reason });
    }

    // Resulting picture
    const after = new Map(inScope.map((c) => [c.id, c.assignedTo || null]));
    moves.forEach((m) => after.set(m.customerId, m.to));
    const summary = { unallocated: 0, protectedCount: protectedCustomers.length, eligibleCount: eligible.length, perRep: {} };
    reps.forEach((r) => (summary.perRep[r] = { total: 0, eligible: 0, protected: 0 }));
    const eligibleIds = new Set(eligible.map((c) => c.id));
    for (const c of inScope) {
        const owner = after.get(c.id);
        if (!owner) { summary.unallocated += 1; continue; }
        summary.perRep[owner].total += 1;
        if (eligibleIds.has(c.id)) summary.perRep[owner].eligible += 1;
        if (isProtected(c)) summary.perRep[owner].protected += 1;
    }

    return { moves, summary, available: avail, transition, threshold: T, capacityPerRep: cap };
}

module.exports = {
    DEFAULT_THRESHOLD,
    INELIGIBLE_STATUSES,
    priorityOf,
    isProtected,
    isEligible,
    repCapacity,
    planAllocation
};