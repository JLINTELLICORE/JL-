const test = require("node:test");
const assert = require("node:assert/strict");
const { makeMemoryRepo } = require("./memoryRepo");
const svc = require("../services/allocationService");
const { planAllocation } = require("../services/allocationPlanner");

const DAY = (n) => new Date(2026, 11, 10 + n, 9, 0, 0); // day 0 = 10 Dec 2026
const pad = (n) => String(n).padStart(3, "0");

// n customers with distinct scores from `top` down (so ranking is unambiguous)
function pool(prefix, n, top, owner = null, extra = {}) {
    return Array.from({ length: n }, (_, i) => ({
        id: `${prefix}${pad(i + 1)}`, score: top - i * 0.1, assignedTo: owner, ...extra
    }));
}
const ids = (list) => list.map((c) => c.id).sort();
const run = (repo, o = {}) => svc.runAllocation(repo, { trigger: "test", actorId: "M001", now: DAY(0), ...o });

// -------------------------------------------------------------------------
test("1. both REPs available, 180 customers -> 30 / 30 / 120, top scores first", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 180, 99));
    const r = await run(repo);
    assert.equal(r.moved, 60);
    assert.equal(repo.ownedBy("S001").length, 30);
    assert.equal(repo.ownedBy("S002").length, 30);
    assert.equal(repo.ownedBy(null).length, 120);
    // REP1 = ranks 1-30, REP2 = ranks 31-60
    assert.deepEqual(ids(repo.ownedBy("S001")), ids(pool("C", 30, 99)));
    assert.deepEqual(ids(repo.ownedBy("S002")), Array.from({ length: 30 }, (_, i) => `C${pad(i + 31)}`).sort());
});

test("idempotent: running again changes nothing and writes no history", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 180, 99));
    await run(repo);
    const h = repo.db.history.length;
    for (let i = 0; i < 3; i++) assert.equal((await run(repo)).moved, 0);
    assert.equal(repo.db.history.length, h);
});

// -------------------------------------------------------------------------
function twoRepsWith30Each(repo) {
    // interleaved scores so both reps hold a mix of high and low
    const all = pool("C", 60, 90);
    all.forEach((c, i) => (c.assignedTo = i % 2 ? "S002" : "S001"));
    repo.addCustomers(all);
    repo.db.setting.lastAvailableReps = ["S001", "S002"];
}

test("2. REP1 on leave: combine both pools, top 30 to REP2, 30 to unallocated (never 60)", async () => {
    const repo = makeMemoryRepo();
    twoRepsWith30Each(repo);
    repo.db.leave.add("S001");
    const r = await run(repo);
    assert.equal(repo.ownedBy("S001").length, 0);
    assert.equal(repo.ownedBy("S002").length, 30);
    assert.equal(repo.ownedBy(null).length, 30);
    assert.deepEqual(ids(repo.ownedBy("S002")), ids(pool("C", 30, 90)));
    assert.equal(r.summary.perRep.S002.total, 30);
});

test("3. REP2 on leave: mirror image", async () => {
    const repo = makeMemoryRepo();
    twoRepsWith30Each(repo);
    repo.db.leave.add("S002");
    await run(repo);
    assert.equal(repo.ownedBy("S002").length, 0);
    assert.equal(repo.ownedBy("S001").length, 30);
    assert.equal(repo.ownedBy(null).length, 30);
    assert.deepEqual(ids(repo.ownedBy("S001")), ids(pool("C", 30, 90)));
});

test("4. REP1 on leave for 5 days: day 1 moves, days 2-5 change nothing", async () => {
    const repo = makeMemoryRepo();
    twoRepsWith30Each(repo);
    repo.db.leave.add("S001");
    const first = await run(repo, { now: DAY(0) });
    assert.ok(first.moved > 0);
    const hist = repo.db.history.length;
    for (let d = 1; d <= 4; d++) {
        const r = await run(repo, { now: DAY(d) });
        assert.equal(r.moved, 0, `day ${d}`);
        assert.equal(repo.ownedBy("S002").length, 30);
        assert.equal(repo.ownedBy("S001").length, 0);
    }
    assert.equal(repo.db.history.length, hist, "no duplicate / repeated history");
});

test("5. REP1 returns: strict rank top 30 -> REP1, next 30 -> REP2, rest unallocated", async () => {
    const repo = makeMemoryRepo();
    twoRepsWith30Each(repo);
    repo.db.leave.add("S001");
    await run(repo);
    repo.db.leave.clear();                       // REP1 back
    await run(repo, { now: DAY(5) });
    assert.equal(repo.ownedBy("S001").length, 30);
    assert.equal(repo.ownedBy("S002").length, 30);
    assert.deepEqual(ids(repo.ownedBy("S001")), ids(pool("C", 30, 90)));
    assert.equal(repo.ownedBy(null).length, 0);  // only 60 customers exist
    assert.equal((await run(repo, { now: DAY(6) })).moved, 0);
});

test("2b. leave scenario with a larger backlog keeps remaining customers unallocated", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 180, 99));
    await run(repo);                              // 30/30/120
    repo.db.leave.add("S001");
    await run(repo, { now: DAY(1) });
    // pool = REP1's 30 + REP2's 30 + 120 unallocated, ranked; REP2 gets the global top 30
    assert.equal(repo.ownedBy("S002").length, 30);
    assert.equal(repo.ownedBy("S001").length, 0);
    assert.equal(repo.ownedBy(null).length, 150);
    assert.deepEqual(ids(repo.ownedBy("S002")), ids(pool("C", 30, 99)));
});

// -------------------------------------------------------------------------
test("6. callback customers never move: not reallocated, not unallocated, owner kept on leave", async () => {
    const repo = makeMemoryRepo();
    twoRepsWith30Each(repo);
    const cbIds = ["C001", "C003", "C005"];       // owned by S001 (even index)
    cbIds.forEach((id) => repo.db.callbacks.add(id));
    repo.db.leave.add("S001");
    await run(repo);
    cbIds.forEach((id) => assert.equal(repo.owner(id), "S001"));
    // callbacks excluded from the calc: REP2 still gets exactly 30 *eligible* customers
    const rep2Eligible = repo.ownedBy("S002").filter((c) => !repo.db.callbacks.has(c.id));
    assert.equal(rep2Eligible.length, 30);
    // nobody who was not a callback stayed with the absent rep
    assert.deepEqual(ids(repo.ownedBy("S001")), cbIds);
});

test("6b. database trigger (modelled) blocks any attempt to move a callback customer", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([{ id: "CB", score: 99, assignedTo: "S001" }]);
    repo.db.callbacks.add("CB");
    await assert.rejects(
        repo.transaction((tx) => tx.moveCustomers([{ customerId: "CB", from: "S001", to: "S002", reason: "x" }], { override: "manual" })),
        /CALLBACK_PROTECTED/
    );
    assert.equal(repo.owner("CB"), "S001");
});

test("7. manually locked customers survive daily allocation (assigned and unassigned)", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([
        ...pool("C", 70, 90),
        { id: "LOCK_ASSIGNED", score: 1, assignedTo: "S001", isLocked: true },   // low score but locked
        { id: "LOCK_POOL", score: 100, assignedTo: null, isLocked: true }        // top score but locked in pool
    ]);
    await run(repo);
    assert.equal(repo.owner("LOCK_ASSIGNED"), "S001");
    assert.equal(repo.owner("LOCK_POOL"), null);
    assert.equal(repo.ownedBy("S001").length, 30, "the locked customer counts towards the 30");
    repo.db.leave.add("S001");
    await run(repo, { now: DAY(1) });
    assert.equal(repo.owner("LOCK_ASSIGNED"), "S001", "locked stays even when owner is on leave");
});

// -------------------------------------------------------------------------
test("8. manager transfer: saved, locked, audited with actor / before / after / reason", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([{ id: "X1", score: 10, assignedTo: "S001" }, { id: "X2", score: 20, assignedTo: null }]);
    const r = await svc.transferCustomers(repo, {
        customerIds: ["X1", "X2"], toRepId: "S002", reason: "VIP request", actorId: "M001", now: DAY(0)
    });
    assert.equal(r.moved, 2);
    assert.equal(repo.owner("X1"), "S002");
    assert.equal(repo.owner("X2"), "S002");
    assert.ok(repo.db.customers.get("X1").isLocked, "manual assignment is locked by default");
    const h = repo.db.history.filter((x) => x.customerId === "X1").pop();
    assert.deepEqual(
        { from: h.from, to: h.to, reason: h.reason, actor: h.actorId, manual: h.isManual },
        { from: "S001", to: "S002", reason: "VIP request", actor: "M001", manual: true }
    );
});

test("8b. validation: reason required, callbacks rejected (whole batch), rep on leave rejected, unknown rep rejected", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([{ id: "A", score: 1, assignedTo: "S001" }, { id: "B", score: 2, assignedTo: "S001" }]);
    repo.db.callbacks.add("B");
    const t = (o) => svc.transferCustomers(repo, { customerIds: ["A"], toRepId: "S002", reason: "r", actorId: "M001", now: DAY(0), ...o });

    await assert.rejects(t({ reason: "  " }), { code: "REASON_REQUIRED" });
    await assert.rejects(t({ customerIds: ["A", "B"] }), { code: "CALLBACK_PROTECTED" });
    assert.equal(repo.owner("A"), "S001", "nothing moved because the batch was rejected");
    await assert.rejects(t({ toRepId: "S999" }), { code: "INVALID_REP" });
    await assert.rejects(t({ customerIds: ["NOPE"] }), { code: "CUSTOMER_NOT_FOUND" });
    await assert.rejects(t({ customerIds: [] }), { code: "NO_CUSTOMERS" });
    repo.db.leave.add("S002");
    await assert.rejects(t({}), { code: "REP_ON_LEAVE" });
});

test("9. daily run after manual edits does not overwrite them; unlock makes customer eligible again", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 100, 90));
    await run(repo);
    // REP1 is full (30), so the manager first has to free one slot ...
    await assert.rejects(
        svc.transferCustomers(repo, { customerIds: ["C100"], toRepId: "S001", reason: "promise", actorId: "M001", now: DAY(0) }),
        { code: "DAILY_LIMIT_REACHED" }
    );
    await svc.transferCustomers(repo, { customerIds: ["C002"], toRepId: null, reason: "make room", actorId: "M001", now: DAY(0), lock: false });
    // ... then gives a LOW scorer (C100) to REP1 and locks it
    await svc.transferCustomers(repo, { customerIds: ["C100"], toRepId: "S001", reason: "promise", actorId: "M001", now: DAY(0) });
    await run(repo, { now: DAY(1) });
    await run(repo, { now: DAY(2) });
    assert.equal(repo.owner("C100"), "S001");
    // unlock -> next run may move it (it is not in the top 60)
    await svc.setLocks(repo, { customerIds: ["C100"], locked: false, reason: "done", actorId: "M001", now: DAY(2) });
    await run(repo, { now: DAY(3) });
    assert.equal(repo.owner("C100"), null);
    assert.equal(repo.ownedBy("S001").length, 30);
    assert.equal(repo.ownedBy("S002").length, 30);
});

test("10. new high-score customers arriving during leave displace the lowest of the covering rep", async () => {
    const repo = makeMemoryRepo();
    twoRepsWith30Each(repo);
    repo.db.leave.add("S001");
    await run(repo);
    repo.addCustomers([{ id: "NEW1", score: 99.9 }, { id: "NEW2", score: 99.8 }, { id: "LOWNEW", score: 1 }]);
    const r = await run(repo, { now: DAY(1) });
    assert.equal(r.moved, 4);                    // 2 in, 2 out
    assert.equal(repo.owner("NEW1"), "S002");
    assert.equal(repo.owner("NEW2"), "S002");
    assert.equal(repo.owner("LOWNEW"), null);
    assert.equal(repo.ownedBy("S002").length, 30);
    assert.equal((await run(repo, { now: DAY(2) })).moved, 0);
});

test("11. no eligible customers: no errors, no moves", async () => {
    const repo = makeMemoryRepo();
    assert.equal((await run(repo)).moved, 0);                          // empty
    repo.addCustomers([
        { id: "D1", score: 99, status: "Closed", assignedTo: "S001" },
        { id: "D2", score: 98, status: "Converted", assignedTo: null }
    ]);
    const r = await run(repo);
    assert.equal(r.moved, 0);
    assert.equal(repo.owner("D1"), "S001");      // finished customers are untouched
});

test("11b. both reps on leave: nobody receives customers", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 20, 90));
    repo.db.leave.add("S001"); repo.db.leave.add("S002");
    const r = await run(repo);
    assert.equal(r.moved, 0);
    assert.equal(repo.ownedBy(null).length, 20);
});

test("12. availability changing DURING a cycle: that cycle stays consistent, the next cycle corrects it", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 100, 90));
    await run(repo);                                           // 30 / 30 / 40
    // REP1's leave is approved right after the run has read availability.
    repo.hooks.afterLeaveRead = async () => repo.db.leave.add("S001");
    const a = run(repo, { now: DAY(1) });
    const b = run(repo, { now: DAY(1) });                      // queued behind a (advisory lock)
    const [ra, rb] = await Promise.all([a, b]);
    assert.deepEqual(ra.availableReps, ["S001", "S002"], "cycle A used one consistent snapshot");
    assert.equal(ra.moved, 0);
    assert.deepEqual(rb.availableReps, ["S002"], "cycle B picked up the new leave");
    assert.equal(repo.ownedBy("S001").length, 0);
    assert.equal(repo.ownedBy("S002").length, 30);
    assert.equal((await run(repo, { now: DAY(1) })).moved, 0);
});

test("12b. failed run rolls back completely (nothing half-applied)", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 70, 90));
    const before = JSON.stringify([...repo.db.customers]);
    await assert.rejects(repo.transaction(async (t) => {
        await t.moveCustomers([{ customerId: "C001", from: null, to: "S001", reason: "x" }], { override: null, trigger: "t" });
        throw new Error("boom");
    }), /boom/);
    assert.equal(JSON.stringify([...repo.db.customers]), before);
    assert.equal(repo.db.history.length, 0);
});

test("12c. automatic path has no override: a locked customer cannot be moved even by buggy code", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([{ id: "L1", score: 5, assignedTo: "S001", isLocked: true }]);
    await assert.rejects(
        repo.transaction((tx) => tx.moveCustomers([{ customerId: "L1", from: "S001", to: null, reason: "x" }], { override: null, trigger: "auto" })),
        /LOCKED_PROTECTED/
    );
    assert.equal(repo.owner("L1"), "S001");
});

// -------------------------------------------------------------------------
test("threshold is configurable and validated", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 100, 90));
    for (const bad of [0, -1, 501, 1.5, "abc", null]) {
        await assert.rejects(svc.setThreshold(repo, { threshold: bad, actorId: "M001" }), { code: "INVALID_THRESHOLD" });
    }
    await svc.setThreshold(repo, { threshold: 10, actorId: "M001", reason: "small team day" });
    await run(repo);
    assert.equal(repo.ownedBy("S001").length, 10);
    assert.equal(repo.ownedBy("S002").length, 10);
    assert.equal(repo.db.activity.at(-1).details.to, 10);
    // raising it fills the gap without shuffling existing customers
    const before = ids(repo.ownedBy("S001"));
    await svc.setThreshold(repo, { threshold: 20, actorId: "M001" });
    await run(repo, { now: DAY(1) });
    assert.equal(repo.ownedBy("S001").length, 20);
    assert.ok(before.every((id) => repo.owner(id) === "S001"), "existing owners keep their customers");
});

test("callback reassignment: only via a pending request, single customer, explicit target", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([{ id: "CB", score: 50, assignedTo: "S001" }]);
    repo.db.callbacks.add("CB");
    repo.db.requests.set("R1", { id: "R1", requestType: "Callback Reassignment", status: "Pending", customerId: "CB" });
    const base = { customerId: "CB", toRepId: "S002", reason: "rep unavailable", actorId: "M001", now: DAY(0) };

    await assert.rejects(svc.reassignCallback(repo, { ...base, requestId: "NOPE" }), { code: "REQUEST_NOT_FOUND" });
    await assert.rejects(svc.reassignCallback(repo, { ...base, requestId: undefined }), { code: "REQUEST_REQUIRED" });
    await svc.reassignCallback(repo, { ...base, requestId: "R1" });
    assert.equal(repo.owner("CB"), "S002");
    repo.db.requests.get("R1").status = "Approved";
    await assert.rejects(svc.reassignCallback(repo, { ...base, toRepId: "S001", requestId: "R1" }), { code: "REQUEST_DECIDED" });
    assert.equal(repo.db.history.at(-1).trigger, "manager-callback-reassignment");
});

test("overview / customer lists expose counts, priorities and flags", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([
        { id: "H", score: 90, assignedTo: "S001" }, { id: "M", score: 60, assignedTo: "S001", isLocked: true },
        { id: "L", score: 10, assignedTo: null }, { id: "CB", score: 80, assignedTo: "S002" }
    ]);
    repo.db.callbacks.add("CB");
    repo.db.leave.add("S002");
    const o = await svc.getOverview(repo, { now: DAY(0) });
    const s1 = o.reps.find((r) => r.id === "S001");
    assert.deepEqual([s1.total, s1.high, s1.medium, s1.locked, s1.available], [2, 1, 1, 1, true]);
    assert.equal(o.reps.find((r) => r.id === "S002").available, false);
    assert.equal(o.reps.find((r) => r.id === "S002").callback, 1);
    assert.equal(o.unallocated.low, 1);
    const l = await svc.listCustomers(repo, { bucket: "unallocated", now: DAY(0) });
    assert.deepEqual(l.items.map((x) => x.id), ["L"]);
});

test("planner is deterministic with tied scores", () => {
    const customers = Array.from({ length: 10 }, (_, i) => ({ id: `T${i}`, score: 50, assignedTo: null, createdAt: new Date(2026, 0, 1) }));
    const a = planAllocation({ customers, reps: ["S001", "S002"], availableReps: ["S001", "S002"], threshold: 3 });
    const b = planAllocation({ customers: [...customers].reverse(), reps: ["S001", "S002"], availableReps: ["S001", "S002"], threshold: 3 });
    const key = (p) => JSON.stringify(p.moves.map((m) => [m.customerId, m.to]).sort());
    assert.equal(key(a), key(b));
});

// -------------------------------------------------------------------------
test("daily limit: manager cannot add more than 30 per rep per day, even when the other rep is on leave", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers([...pool("A", 30, 90, "S001"), ...pool("B", 5, 10, null)]);
    const add = (id, to = "S001") =>
        svc.transferCustomers(repo, { customerIds: [id], toRepId: to, reason: "r", actorId: "M001", now: DAY(0) });

    // REP1 already has 30 -> the 31st is refused with a clear, structured error
    await assert.rejects(add("B001"), (e) => {
        assert.equal(e.code, "DAILY_LIMIT_REACHED");
        assert.deepEqual([e.details.limit, e.details.current, e.details.incoming], [30, 30, 1]);
        return true;
    });
    assert.equal(repo.owner("B001"), null, "nothing was moved");

    // the other rep still has room
    await add("B001", "S002");
    assert.equal(repo.owner("B001"), "S002");

    // REP2 on leave -> REP1's limit is STILL 30
    repo.db.leave.add("S002");
    await assert.rejects(add("B002"), { code: "DAILY_LIMIT_REACHED" });

    // finished customers do not count against the limit
    repo.db.customers.get("A001").status = "Converted";
    await add("B002");
    assert.equal(repo.owner("B002"), "S001");

    const lim = await svc.getDailyLimits(repo, { now: DAY(0) });
    assert.equal(lim.reps.find((r) => r.id === "S001").limit, 30);
    assert.equal(lim.reps.find((r) => r.id === "S001").covering, true);
    assert.equal(lim.reps.find((r) => r.id === "S002").limit, 0);
});

test("getDailyLimits: both reps present -> 30 each", async () => {
    const repo = makeMemoryRepo();
    repo.addCustomers(pool("C", 10, 90, "S001"));
    const lim = await svc.getDailyLimits(repo, { now: DAY(0) });
    assert.deepEqual(lim.reps.map((r) => [r.id, r.limit, r.covering]), [["S001", 30, false], ["S002", 30, false]]);
    assert.equal(lim.reps[0].active, 10);
});