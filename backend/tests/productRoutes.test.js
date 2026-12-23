// Product rule with 4 reps: Loan 1<->4, Card 2<->3, Fixed Deposit 3<->4.
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeMemoryRepo } = require("./memoryRepo");
const svc = require("../services/allocationService");

const now = new Date(2026, 11, 23, 9);
const REPS = ["S001", "S002", "S003", "S004"];
const LOAN = "Personal Loan", CARD = "Credit Card", FD = "Fixed Deposit";

function setup(perProduct = 10) {
    const repo = makeMemoryRepo();
    repo.db.reps = REPS.map((id, i) => ({ id, name: `Rep ${i + 1}` }));
    [LOAN, CARD, FD].forEach((product, p) =>
        repo.addCustomers(Array.from({ length: perProduct }, (_, i) => ({ id: `${"LCF"[p]}${i}`, product, score: 90 - i - p * 0.1 }))));
    return repo;
}
const run = (repo) => svc.runAllocation(repo, { trigger: "test", now });
const move = (repo, id, to) => svc.transferCustomers(repo, { customerIds: [id], toRepId: to, reason: "r", lock: true, actorId: "M001", now });
const owners = (repo, product) =>
    [...new Set([...repo.db.customers.values()].filter((c) => c.product === product).map((c) => c.assignedTo))].sort();

test("normal day: loans to rep 1, cards to rep 2", async () => {
    const repo = setup(); await run(repo);
    assert.deepEqual(owners(repo, LOAN), ["S001"]);
    assert.deepEqual(owners(repo, CARD), ["S002"]);
    assert.ok(owners(repo, FD).every((r) => ["S003", "S004"].includes(r)));
});

for (const [rep, product, cover] of [["S001", LOAN, "S004"], ["S002", CARD, "S003"], ["S003", FD, "S004"], ["S004", FD, "S003"]]) {
    test(`${rep} on leave: ${product} goes only to ${cover}, and returns to normal after`, async () => {
        const repo = setup(); await run(repo);
        repo.db.leave.add(rep); await run(repo);
        assert.deepEqual(owners(repo, product), [cover]);
        assert.equal(repo.ownedBy(rep).length, 0);
        repo.db.leave.clear(); await run(repo);
        assert.deepEqual(owners(repo, LOAN), ["S001"]);
        assert.deepEqual(owners(repo, CARD), ["S002"]);
    });
}

test("leave cover never goes over 30", async () => {
    const repo = setup(40); await run(repo);
    repo.db.leave.add("S001"); await run(repo);
    REPS.forEach((r) => assert.ok(repo.ownedBy(r).length <= 30, r));
    assert.ok(repo.ownedBy("S002").every((c) => c.product === CARD));
});

test("both loan reps on leave: loans wait, nobody else gets them", async () => {
    const repo = setup(); await run(repo);
    repo.db.leave.add("S001").add("S004"); await run(repo);
    assert.deepEqual(owners(repo, LOAN), [null]);
});

test("manager move: every product x rep combination", async () => {
    const allowed = { L: ["S001", "S004"], C: ["S002", "S003"], F: ["S003", "S004"] };
    for (const p of "LCF") for (const to of REPS) {
        const repo = setup(3);
        if (allowed[p].includes(to)) { await move(repo, `${p}0`, to); assert.equal(repo.owner(`${p}0`), to); }
        else { await assert.rejects(move(repo, `${p}0`, to), { code: "PRODUCT_MISMATCH" }); assert.equal(repo.owner(`${p}0`), null); }
    }
});

test("a manager move is kept by the next automatic run; 30 limit still applies", async () => {
    const repo = setup(); await run(repo);
    await move(repo, "L0", "S004"); await run(repo);
    assert.equal(repo.owner("L0"), "S004");
    repo.addCustomers(Array.from({ length: 30 }, (_, i) => ({ id: `X${i}`, product: FD, score: 1, assignedTo: "S004" })));
    await assert.rejects(move(repo, "L1", "S004"), { code: "DAILY_LIMIT_REACHED" });
});

test("customers moved by the manager count towards the 30 of the covering rep", async () => {
    const repo = setup(20); await run(repo);
    await move(repo, "L0", "S004"); await move(repo, "L1", "S004");
    repo.db.leave.add("S001").add("S003"); await run(repo);
    assert.equal(repo.ownedBy("S004").length, 30);
    assert.equal(repo.owner("L0"), "S004");
    assert.equal((await run(repo)).moved, 0, "running again changes nothing");
});

test("product name upper/lower case does not matter", async () => {
    const repo = setup(0);
    repo.addCustomers([{ id: "A", product: " personal LOAN ", score: 9 }]);
    await assert.rejects(move(repo, "A", "S002"), { code: "PRODUCT_MISMATCH" });
    await run(repo); assert.equal(repo.owner("A"), "S001");
});

test("callback reassignment follows the product rule", async () => {
    const repo = setup(3); await run(repo);
    repo.db.callbacks.add("L0");
    repo.db.requests.set("R1", { id: "R1", requestType: "Callback Reassignment", status: "Pending", customerId: "L0" });
    const go = (toRepId) => svc.reassignCallback(repo, { customerId: "L0", toRepId, requestId: "R1", reason: "r", actorId: "M001", now });
    await assert.rejects(go("S002"), { code: "PRODUCT_MISMATCH" });
    await go("S004"); assert.equal(repo.owner("L0"), "S004");
});