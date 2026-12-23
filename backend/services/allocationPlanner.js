// backend/services/allocationPlanner.js
//
// PURE allocation logic. No database, no clock, no randomness:
// the same input always produces the same plan, and running the plan's
// output through the planner again produces ZERO moves (idempotent).
//
// Customer shape expected by the planner:
//   { id, assignedTo: repId|null, score: number, status, isCallback, isLocked, createdAt, product, calledBy }
//
// PRODUCT ROUTING (config/productRoutes.js)
//   * Primary REP(s) available -> only the available primary REP(s) receive the product's customers.
//   * All primaries on leave   -> the product is covered by the OTHER available REPs who hold it
//                                 (cover list). Single-product REPs never cover each other.
//     (combined pool, each REP max `threshold`, same as the leave rule before)
//   * Product not in the map   -> any available REP may receive it.
//   * Every REP still gets at most `threshold` (30) customers per day.
//   * With an empty route map the result is exactly the original allocation.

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

function isFinishedStatus(c) {
    return INELIGIBLE_STATUSES.has(String(c.status || "").trim().toLowerCase());
}

function isEligible(c) {
    return !isProtected(c) && !isFinishedStatus(c);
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

// The route of this customer's product: { primary: [repIds], cover: [repIds] }, or null when not routed.
function routeFor(c, routes) {
    // Upper/lower case does not matter ("personal loan" = "Personal Loan").
    const product = String(c.product || "").trim().toLowerCase();
    const key = product && Object.keys(routes || {}).find((k) => k.toLowerCase() === product);
    if (!key) return null;
    const r = routes[key] || {};
    return { primary: r.primary || [], cover: r.cover || [] };
}

// Which available REPs may receive this customer, in REP priority order.
//  - a primary REP is available   -> only the available primary REP(s)
//  - every primary REP is on leave -> the other available REPs who hold the product (primary or cover)
//  - product not routed            -> any available REP
function allowedReps(c, avail, routes) {
    const route = routeFor(c, routes);
    if (!route) return avail;
    const primary = avail.filter((r) => route.primary.includes(r));
    if (primary.length) return primary;
    const holders = [...route.primary, ...route.cover];
    return avail.filter((r) => holders.includes(r));
}

// Every REP who handles this customer's product. A manager may move the customer only between these.
// Product not routed -> any REP.
function productHolders(c, reps, routes) {
    const route = routeFor(c, routes);
    if (!route) return reps;
    return reps.filter((r) => route.primary.includes(r) || route.cover.includes(r));
}

// LEAVE RULE: one shared budget per REP. A cover REP's cards and its own FD come from the same
// pool of 30, ranked together by propensity.
function budgetKey(c, rep, routes) {
    return rep;
}

// LEAVE RULE: a cover REP that called this customer and still holds it keeps it while it is available.
function pinnedRep(c, avail, routes) {
    const route = routeFor(c, routes);
    if (!route) return null;
    const callers = Array.isArray(c.calledBy) ? c.calledBy : [];
    return callers.find((r) => r === c.assignedTo && avail.includes(r) && route.cover.includes(r) && !route.primary.includes(r)) || null;
}

/**
 * @param {object}   input
 * @param {object[]} input.customers
 * @param {string[]} input.reps               all REP ids, in priority order e.g. ["S001","S002","S003"]
 * @param {string[]} input.availableReps      reps NOT on approved leave today
 * @param {number}   input.threshold          customers per available REP
 * @param {string[]|null} input.previousAvailable  availability used by the previous run (null = first run)
 * @param {string[]|null} input.previousKnown      REPs that existed at the previous run (null = all known).
 *                                                 A REP added since then does not trigger a re-deal.
 * @param {object}   input.routes             { "Product name": "REP id" }
 */
function planAllocation({
    customers,
    reps,
    availableReps,
    threshold = DEFAULT_THRESHOLD,
    previousAvailable = null,
    previousKnown = null,
    routes = {}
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

    // A REP that was added after the previous run is not a change in availability:
    // it only receives customers of its own products (stable rule), nobody else is re-dealt.
    const newReps = previousKnown ? avail.filter((r) => !previousKnown.includes(r)) : [];
    const comparable = avail.filter((r) => !newReps.includes(r));
    const transition = previousAvailable == null || !sameSet(previousAvailable, comparable);

    // target owner for every eligible customer (null = unallocated pool)
    const target = new Map(eligible.map((c) => [c.id, null]));

    if (avail.length) {
        // Customers the manager moved by hand (locked) stay with their REP and use up part of
        // that REP's daily limit, so moved + automatic customers together never exceed `cap`.
        const free = {};
        for (const r of avail) {
            const held = protectedCustomers.filter((c) => c.isLocked && c.assignedTo === r && !isFinishedStatus(c)).length;
            free[r] = Math.max(0, cap - held);
        }
        const allowed = (c) => allowedReps(c, avail, routes);
        // LEAVE RULE: a cover REP's cards and its own FD share one pool of `cap` (30), ranked by propensity.
        // A cover REP keeps the customers it has already called, while it is available.
        const slot = (c, rep) => budgetKey(c, rep, routes);
        const left = (c, rep) => (slot(c, rep) in free ? free[slot(c, rep)] : cap);
        const take = (c, rep) => { free[slot(c, rep)] = left(c, rep) - 1; };
        const pinnedTo = (c) => pinnedRep(c, avail, routes);

        if (transition) {
            // Availability changed (or first run): strict ranking.
            // Pinned customers first, then best customer goes to the first allowed REP with room.
            for (const c of rank) {
                const pin = pinnedTo(c);
                if (pin && left(c, pin) > 0) {
                    target.set(c.id, pin);
                    take(c, pin);
                }
            }
            for (const c of rank) {
                if (target.get(c.id)) continue;
                const rep = allowed(c).find((r) => left(c, r) > 0);
                if (rep) {
                    target.set(c.id, rep);
                    take(c, rep);
                }
            }
        } else {
            // Stable day: nobody is moved unless they must be.
            // The pool = who would be placed by the strict ranking (each REP's top `cap`
            // of the customers it may take). Customers outside the pool are released.
            const strictFree = { ...free };
            const strictLeft = (c, r) => (slot(c, r) in strictFree ? strictFree[slot(c, r)] : cap);
            const pool = new Set();
            for (const c of rank) {
                const pin = pinnedTo(c);
                if (pin && strictLeft(c, pin) > 0) {
                    pool.add(c.id);
                    strictFree[slot(c, pin)] = strictLeft(c, pin) - 1;
                }
            }
            for (const c of rank) {
                if (pool.has(c.id)) continue;
                const rep = allowed(c).find((r) => strictLeft(c, r) > 0);
                if (rep) {
                    pool.add(c.id);
                    strictFree[slot(c, rep)] = strictLeft(c, rep) - 1;
                }
            }

            const placed = new Set();
            // 1. Pinned customers stay with the cover REP that called them.
            for (const c of rank) {
                if (!pool.has(c.id)) continue;
                const pin = pinnedTo(c);
                if (pin && left(c, pin) > 0) {
                    target.set(c.id, pin);
                    take(c, pin);
                    placed.add(c.id);
                }
            }
            // 2. Customers keep their current REP while it is allowed and has room.
            for (const c of rank) {
                if (!pool.has(c.id) || placed.has(c.id)) continue;
                if (avail.includes(c.assignedTo) && allowed(c).includes(c.assignedTo) && left(c, c.assignedTo) > 0) {
                    target.set(c.id, c.assignedTo);
                    take(c, c.assignedTo);
                    placed.add(c.id);
                }
            }
            // 3. Everyone else in the pool goes to the allowed REP with most room.
            for (const c of rank) {
                if (!pool.has(c.id) || placed.has(c.id)) continue;
                const candidates = allowed(c).filter((r) => left(c, r) > 0);
                if (!candidates.length) continue;
                const rep = candidates.sort((a, b) => left(c, b) - left(c, a) || avail.indexOf(a) - avail.indexOf(b))[0];
                target.set(c.id, rep);
                take(c, rep);
            }
        }
    }

    const moves = [];
    for (const c of eligible) {
        const from = c.assignedTo || null;
        const to = target.get(c.id);
        if (from === to) continue;

        const route = routeFor(c, routes);
        const product = String(c.product || "").trim();
        const primaryOnLeave = route && route.primary.length && !route.primary.some((r) => avail.includes(r));
        let reason;
        if (to === null) {
            reason = from && !avail.includes(from)
                ? `${from} on leave: not in top ${T} of combined pool, moved to unallocated`
                : `Not in the top ${T} ranked for the representatives allowed to take it, moved to unallocated`;
        } else if (transition && from && !avail.includes(from)) {
            reason = `${from} on leave: combined pool ranked by propensity`;
        } else if (transition) {
            reason = "Availability changed: ranked allocation";
        } else if (route && primaryOnLeave && to !== null && from !== to) {
            reason = `Product routing: ${product} primary rep on leave, covered by ${to}`;
        } else if (route && !primaryOnLeave && route.primary.includes(to) && from !== to) {
            reason = `Product routing: ${product} is handled by ${to}`;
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
    routeFor,
    allowedReps,
    productHolders,
    planAllocation
};