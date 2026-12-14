// backend/services/allocationScheduler.js
// Runs the automatic allocation without anyone having to be logged in.
// Safe to run often: the allocation is idempotent (no change => no database writes)
// and serialised by a database advisory lock, even with several server instances.

const prisma = require("../prismaClient");
const { makeRepo } = require("./allocationRepo");
const { runAllocation } = require("./allocationService");

const repo = makeRepo(prisma);
const HOUR = 60 * 60 * 1000;
let running = false;

async function tick(trigger) {
    if (running) return;
    running = true;
    try {
        const r = await runAllocation(repo, { trigger });
        if (r.moved) console.log(`[allocation] ${trigger}: moved ${r.moved} customer(s)`);
    } catch (err) {
        console.error(`[allocation] ${trigger} failed:`, err.message);
    } finally {
        running = false;
    }
}

function startAllocationScheduler() {
    if (String(process.env.ALLOCATION_SCHEDULER || "on").toLowerCase() === "off") {
        console.log("[allocation] scheduler disabled (ALLOCATION_SCHEDULER=off)");
        return () => {};
    }

    const startup = setTimeout(() => tick("startup"), 5000);

    // Hourly check; the date-change (a REP's leave starting / ending) is picked up within the hour.
    const hourly = setInterval(() => tick("scheduled"), HOUR);

    // Extra run just after midnight so leave starting/ending today applies right away.
    let midnight;
    const arm = () => {
        const n = new Date();
        const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 10);
        midnight = setTimeout(() => { tick("daily"); arm(); }, next - n);
    };
    arm();

    return () => { clearTimeout(startup); clearInterval(hourly); clearTimeout(midnight); };
}

module.exports = { startAllocationScheduler };