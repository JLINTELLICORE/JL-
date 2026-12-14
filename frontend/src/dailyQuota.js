// frontend/src/dailyQuota.js
// Daily call limit helpers.
//   * Every rep may be given `threshold` customers per day (30).
//   * The limit stays 30 when a teammate is on leave; the present rep gets the top 30 of the combined pool.
// The server is the source of truth for the limits (GET /api/daily-limit); this file only
// reads them and builds "who should I call today" from the customers already in the browser.

import API from "./api";

export const DEFAULT_DAILY_LIMIT = 30;

// { threshold, reps: [{ id, name, available, limit, covering, active }] }  or null if unreachable
export async function fetchDailyLimits() {
    try {
        return (await API.get("/daily-limit")).data;
    } catch {
        return null;
    }
}

export function limitFor(limits, repId) {
    const rep = limits?.reps?.find(r => r.id === repId);
    return rep ? rep.limit : DEFAULT_DAILY_LIMIT;
}

// A finished customer (sold / not interested / closed) does not need another call.
export function isFinishedCustomer(customer) {
    const outcome = customer?.lastCallOutcome;
    const status = String(customer?.status || "").trim().toLowerCase();

    return (
        outcome === "Sale" ||
        outcome === "Not Interested" ||
        ["converted", "not interested", "closed", "completed", "won", "lost", "do not call"].includes(status)
    );
}

export function isCalledToday(customer, now = new Date()) {
    if (!customer?.lastCallAt) return false;

    const d = new Date(customer.lastCallAt);

    return (
        !Number.isNaN(d.getTime()) &&
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
    );
}

// Today's call list for one rep: highest propensity first, never more than `limit`.
// A customer already called today stays in the list (even if the call finished them),
// so the numbers do not jump around while the rep works through the day.
export function buildCallList(customers, repId, limit, now = new Date()) {
    const pool = customers
        .filter(c => c.assignedTo === repId)
        .filter(c => !isFinishedCustomer(c) || isCalledToday(c, now))
        .sort((a, b) => Number(b.propensity || 0) - Number(a.propensity || 0));

    const list = pool.slice(0, Math.max(0, limit));
    const called = list.filter(c => isCalledToday(c, now)).length;

    return {
        list,
        total: list.length,
        called,
        remaining: list.length - called
    };
}

// Customers a rep still has to work on (used for the "add more than the limit" check).
export function activeLoad(customers, repId) {
    return customers.filter(
        c => c.assignedTo === repId && !isFinishedCustomer(c)
    ).length;
}

export function limitMessage(repName, current, limit) {
    return `${repName} already has ${current} customer(s) to call today. The daily limit is ${limit}, so no more customers can be added today.`;
}