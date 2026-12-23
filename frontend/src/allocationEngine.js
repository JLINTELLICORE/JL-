// frontend/src/allocationEngine.js
// Allocation now runs on the SERVER (backend/services/allocationService.js).
// This file keeps the same exports the app already imports.

import API from "./api";
import { flushSync, refreshFromDatabase } from "./dataSync";

export const SALES_REPS = ["S001", "S002", "S003", "S004"];
export const HIGH_PROPENSITY = 75;
export const SCAN_INTERVAL_MS = 3 * 60 * 60 * 1000; // 3 hours

// ---------- leave helper (unchanged, used by the callback reassignment screens) ----------
export function isOnApprovedLeave(repId, requests, now = new Date()) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    return requests.some((r) => {
        if (r.type !== "Leave" || r.status !== "Approved") return false;
        if (String(r.salesId) !== String(repId) || !r.from || !r.to) return false;
        const from = new Date(r.from + "T00:00:00");
        const to = new Date(r.to + "T23:59:59");
        return today >= from && today <= to;
    });
}

// Ask the server to run the allocation, then reload customers from the database.
// Only Managers/Admins may trigger it; for Sales users this just refreshes their data.
// The server also runs it by itself hourly and at midnight.
let inFlight = false;
export async function scanAllocations(trigger = "scheduled") {
    if (inFlight) return { skipped: true };
    inFlight = true;
    try {
        let role = null;
        try { role = JSON.parse(localStorage.getItem("crm_user") || "null")?.role; } catch { /* ignore */ }

        let result = null;
        if (["Manager", "Admin", "Super Admin"].includes(role)) {
            await flushSync(); // make sure an approved leave has reached the database first
            result = (await API.post("/allocation-manager/run", { trigger })).data;
        }
        await refreshFromDatabase();
        return { skipped: false, result };
    } catch (err) {
        console.error("Allocation scan failed:", err?.response?.data?.message || err.message);
        return { skipped: false, error: true };
    } finally {
        inFlight = false;
    }
}