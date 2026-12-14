// In-memory repository used only by tests. It mimics what PostgreSQL gives us:
//  * one transaction at a time (advisory lock) with rollback on error
//  * the ownership trigger (callback / locked customers cannot change owner without override)
const crypto = require("crypto");

function makeMemoryRepo() {
    const db = {
        setting: { threshold: 30, lastAvailableReps: null, lastRunAt: null },
        reps: [{ id: "S001", name: "Rep 1" }, { id: "S002", name: "Rep 2" }],
        leave: new Set(),
        customers: new Map(),
        callbacks: new Set(),
        requests: new Map(),
        history: [],
        activity: []
    };
    const clone = () => ({
        setting: { ...db.setting },
        customers: new Map([...db.customers].map(([k, v]) => [k, { ...v }])),
        history: [...db.history],
        activity: [...db.activity],
        requests: new Map([...db.requests].map(([k, v]) => [k, { ...v }]))
    });

    let chain = Promise.resolve();

    const tx = {
        async lockAllocation() {},
        async getSetting() { return { ...db.setting }; },
        async saveSetting(p) { Object.assign(db.setting, Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined))); },
        async getReps() { return db.reps.map((r) => ({ ...r })); },
        async getRepsOnLeave() {
            const snapshot = [...db.leave];
            if (repo.hooks.afterLeaveRead) { const h = repo.hooks.afterLeaveRead; repo.hooks.afterLeaveRead = null; await h(); }
            return snapshot;
        },
        async getCustomers() { return [...db.customers.values()].map((c) => ({ ...c })); },
        async getCallbackCustomerIds() { return new Set(db.callbacks); },
        async getRequest(id) { return db.requests.get(id) ? { ...db.requests.get(id) } : null; },
        async moveCustomers(moves, { override = null, actorId = null, trigger, isManual = false, details = {} }) {
            for (const m of moves) {
                const c = db.customers.get(m.customerId);
                if ((c.assignedTo || null) !== m.from) { const e = new Error("changed"); e.code = "CONCURRENT_CHANGE"; throw e; }
                if (db.callbacks.has(c.id) && override !== "callback") throw new Error(`CALLBACK_PROTECTED ${c.id}`);
                if (c.isLocked && !["manual", "callback"].includes(override)) throw new Error(`LOCKED_PROTECTED ${c.id}`);
                c.assignedTo = m.to;
            }
            await this.writeHistory(moves.map((m) => ({ ...m, trigger, isManual, actorId, details })));
        },
        async writeHistory(rows) {
            rows.forEach((r) => db.history.push({ id: crypto.randomUUID(), ...r }));
        },
        async setLock(ids, locked, { actorId, reason }) {
            ids.forEach((id) => {
                const c = db.customers.get(id);
                c.isLocked = locked; c.lockReason = locked ? reason : null; c.lockedById = locked ? actorId : null;
            });
        },
        async writeActivity(a) { db.activity.push(a); }
    };

    const repo = {
        db,
        hooks: {},
        async transaction(fn) {
            const run = chain.then(async () => {
                const snap = clone();
                try { return await fn(tx); }
                catch (e) { Object.assign(db, snap); throw e; }   // rollback
            });
            chain = run.catch(() => {});
            return run;
        }
    };

    // ---- test helpers ----
    repo.addCustomers = (specs) => specs.forEach((s) => db.customers.set(s.id, {
        name: s.id, assignedTo: null, score: 0, status: "New", isLocked: false, lockReason: null,
        createdAt: new Date(2026, 0, 1), ...s
    }));
    repo.owner = (id) => db.customers.get(id).assignedTo;
    repo.ownedBy = (rep) => [...db.customers.values()].filter((c) => (c.assignedTo || null) === rep);
    return repo;
}

module.exports = { makeMemoryRepo };