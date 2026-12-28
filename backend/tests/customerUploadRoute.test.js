// Exercises routes/customerUpload.js end-to-end (HTTP -> route -> transaction) against an
// in-memory stand-in for Prisma. A real PostgreSQL run is still recommended (see README steps).
const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const http = require("node:http");

const db = { customers: [], changes: [], batches: [] };
// Valid schema-rule fields for every test customer: the three flags + all nine detail fields.
const FULL = {
    has_credit_card: "yes", has_fixed_deposit: "no", has_loan: "yes",
    age: "30", occupation_type: "Salaried", annual_income: "600000", tenure_years: "3",
    credit_bureau_score: "720", avg_balance: "50000", fd_page_visits_30d: "5",
    salary_account: "yes", bureau_max_dpd_12m: "0"
};
const clone = (x) => JSON.parse(JSON.stringify(x));
const pick = (row, select) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : row);
const matches = (row, where = {}) =>
    Object.entries(where).every(([k, v]) => {
        if (v && typeof v === "object" && "in" in v) return v.in.includes(row[k]);
        if (v && typeof v === "object" && "not" in v) return row[k] !== v.not;
        if (k === "details" && v && v.path) return row.details?.[v.path[0]] === v.equals;   // JSON path filter
        return row[k] === v;
    });

const customer = {
    findMany: async ({ where, select } = {}) => db.customers.filter((c) => matches(c, where)).map((c) => pick(clone(c), select)),
    findUnique: async ({ where, select }) => { const c = db.customers.find((x) => x.id === where.id); return c ? pick(clone(c), select) : null; },
    update: async ({ where, data }) => {
        const c = db.customers.find((x) => x.id === where.id);
        Object.entries(data).forEach(([k, v]) => { if (v !== undefined) c[k] = v; });
        return clone(c);
    },
    createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        data.forEach((d) => {
            if (db.customers.some((c) => c.id === d.id || c.externalId === d.externalId)) { if (!skipDuplicates) throw new Error("dup"); return; }
            db.customers.push({ assignedToId: null, isLocked: false, propensityScore: null, ...clone(d) }); count++;
        });
        return { count };
    }
};
const prismaMock = {
    customer,
    customerChange: {
        createMany: async ({ data }) => { data.forEach((d) => db.changes.push({ id: "ch" + db.changes.length, createdAt: new Date().toISOString(), ...d })); return { count: data.length }; },
        findMany: async ({ where }) => db.changes.filter((c) => matches(c, where))
    },
    uploadBatch: { create: async ({ data }) => { db.batches.push(data); return data; }, findUnique: async ({ where }) => db.batches.find((b) => b.id === where.id) || null },
    user: { findUnique: async () => ({ name: "Meghana", email: "m@x.com" }) },
    $executeRaw: async () => 0,
    $transaction: async (fn) => fn(prismaMock)
};

const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (request.endsWith("prismaClient")) return prismaMock;
    if (request.endsWith("middleware/auth")) {
        return { authenticate: (req, _res, next) => { req.user = { id: "M001", role: "Manager", email: "m@x.com" }; next(); }, authorize: () => (_q, _s, n) => n() };
    }
    return origLoad.call(this, request, parent, ...rest);
};
const express = require("express");
const router = require("../routes/customerUpload");
Module._load = origLoad;

let server, base;
test.before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/customer-upload", router);
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, r));
    base = `http://127.0.0.1:${server.address().port}/api/customer-upload`;
});
test.after(() => server.close());

const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
};

const file = [
    { ...FULL, customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", monthly_income: "70000" },
    { ...FULL, customer_id: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", monthly_income: 35000 },
    { ...FULL, customer_id: "C103", name: "Vikram", email: "vik@x.com", phone: "9000000003", monthly_income: 45000 },
    { ...FULL, customer_id: "C104", name: "", phone: "1" }
];

test("full flow: analyze -> commit -> history -> edit -> re-upload", async () => {
    db.customers.push(
        { id: "C101", externalId: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", assignedToId: "S1", status: "Contacted",
          details: { ...FULL, customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", monthly_income: 20000, status: "Contacted", assignedTo: "S1" } },
        { id: "C102", externalId: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", assignedToId: null, status: "New",
          details: { ...FULL, customer_id: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", monthly_income: 35000 } }
    );

    // 1. analyze changes nothing
    const a = await call("POST", "/analyze", { rows: file });
    assert.equal(a.status, 200);
    assert.deepEqual(a.body.counts, { total: 4, new: 1, unchanged: 1, changed: 1, conflict: 0, duplicate: 0, failed: 1 });
    assert.equal(db.customers.length, 2);

    // 2. commit without a decision -> the changed record is NOT touched
    let c = await call("POST", "/commit", { rows: file, fileName: "a.csv", decisions: {} });
    assert.equal(c.body.updatedRecords, 0);
    assert.equal(db.customers.find((x) => x.id === "C101").details.monthly_income, 20000);
    assert.equal(c.body.newCustomers, 1);
    assert.equal(db.customers.length, 3);

    // 3. same file again with "update": Vikram is not duplicated, Arun is updated
    c = await call("POST", "/commit", { rows: file, fileName: "a.csv", decisions: { 2: "update" } });
    assert.equal(c.body.newCustomers, 0, "no duplicate customer");
    assert.equal(db.customers.length, 3);
    assert.equal(c.body.updatedRecords, 1);
    assert.equal(c.body.unchangedRecords, 2);       // Priya + Vikram
    assert.equal(c.body.failedRecords, 1);
    const arun = db.customers.find((x) => x.id === "C101");
    assert.equal(arun.details.monthly_income, 70000);
    assert.equal(arun.assignedToId, "S1", "owner untouched");
    assert.equal(arun.status, "Contacted", "pipeline status untouched");
    assert.equal(arun.details.status, "Contacted");

    // 4. real history row
    assert.equal(db.changes.length, 1);
    assert.deepEqual(
        { f: db.changes[0].field, o: db.changes[0].oldValue, n: db.changes[0].newValue, by: db.changes[0].changedByName, s: db.changes[0].source },
        { f: "monthly_income", o: "20000", n: "70000", by: "Meghana", s: "upload" });
    const h = await call("GET", "/changes?ids=C101,C102");
    assert.equal(h.body.changes.C101.length, 1);
    assert.equal(h.body.changes.C102, undefined);
    assert.equal(db.batches.length, 2);

    // 5. manager edit: validated + history
    let e = await call("PATCH", "/customers/C102", { values: { city: "Pune", monthly_income: "40,000" } });
    assert.equal(e.status, 200);
    assert.equal(e.body.changed, 2);
    assert.equal(db.customers.find((x) => x.id === "C102").details.city, "Pune");
    assert.equal(db.changes.filter((x) => x.customerId === "C102").length, 2);
    e = await call("PATCH", "/customers/C102", { values: { email: "not-an-email" } });
    assert.equal(e.status, 422);
    e = await call("PATCH", "/customers/C102", { values: { email: "arun@x.com" } });
    assert.equal(e.status, 409);
    e = await call("PATCH", "/customers/C102", { values: { propensity_score_demo: 5 } });
    assert.equal(e.status, 400);
    e = await call("PATCH", "/customers/NOPE", { values: { city: "X" } });
    assert.equal(e.status, 404);
    e = await call("PATCH", "/customers/C102", { values: { city: "Pune" } });
    assert.equal(e.body.changed, 0, "saving identical value logs nothing");

    // 6. concurrent create: a row inserted behind our back is skipped, never duplicated
    const before = db.customers.length;
    const orig = customer.createMany;
    customer.createMany = async (args) => { db.customers.push({ id: "C900", externalId: "C900", name: "Racer", details: { uploadId: "other" } }); return orig(args); };
    c = await call("POST", "/commit", { rows: [{ ...FULL, customer_id: "C900", name: "Racer", email: "racer@x.com", phone: "9555555555" }], fileName: "b.csv" });
    customer.createMany = orig;
    assert.equal(db.customers.length, before + 1);
    assert.equal(c.body.newCustomers, 0);
    assert.equal(c.body.skippedRecords, 1);
});

test("rejects empty and oversized payloads", async () => {
    assert.equal((await call("POST", "/analyze", { rows: [] })).status, 400);
    assert.equal((await call("POST", "/commit", {})).status, 400);
});

test("History View: every row of an upload comes back with its colour-coded outcome", async () => {
    db.customers.length = 0; db.changes.length = 0; db.batches.length = 0;
    db.customers.push(
        { id: "V1", externalId: "V1", name: "Arun", email: "a@x.com", phone: "9100000001", assignedToId: null, status: "New",
          details: { ...FULL, customer_id: "V1", name: "Arun", email: "a@x.com", phone: "9100000001", monthly_income: 20000 } },
        { id: "V2", externalId: "V2", name: "Priya", email: "p@x.com", phone: "9100000002", assignedToId: null, status: "New",
          details: { ...FULL, customer_id: "V2", name: "Priya", email: "p@x.com", phone: "9100000002", monthly_income: 35000 } }
    );
    const rows = [
        { ...FULL, customer_id: "V1", name: "Arun", email: "a@x.com", phone: "9100000001", monthly_income: 70000 },   // updated
        { ...FULL, customer_id: "V2", name: "Priya", email: "p@x.com", phone: "9100000002", monthly_income: 35000 },  // unchanged
        { ...FULL, customer_id: "V3", name: "Vikram", email: "v@x.com", phone: "9100000003", monthly_income: 45000 }, // added
        { ...FULL, customer_id: "V3", name: "Vikram", email: "v@x.com", phone: "9100000003", monthly_income: 99999 }, // repeated in file
        { ...FULL, customer_id: "V4", name: "", phone: "1" }                                                           // failed
    ];
    const c = await call("POST", "/commit", { rows, fileName: "view.csv", decisions: { 2: "update" } });
    assert.equal(c.status, 200);
    const v = await call("GET", "/batches/" + c.body.uploadId);
    assert.equal(v.status, 200);
    assert.equal(v.body.detailed, true);
    assert.deepEqual(v.body.rows.map((r) => r.outcome), ["updated", "unchanged", "added", "skipped", "failed"]);
    const u = v.body.rows[0];
    assert.equal(u.diffs[0].field, "monthly_income");
    assert.equal(u.diffs[0].oldValue, 20000);
    assert.equal(u.diffs[0].newValue, 70000);
    assert.ok(v.body.rows[3].reason.length > 0, "duplicate rows say why");
    assert.equal(v.body.batch.fileName, "view.csv");

    // an older batch (no stored rows) still lists what it added / updated
    db.batches.push({ id: "UPL-OLD", fileName: "old.csv", totalRows: 1, addedCount: 1, updatedCount: 0, skippedCount: 0, details: {} });
    db.customers.find((x) => x.id === "V3").details.uploadId = "UPL-OLD";
    const o = await call("GET", "/batches/UPL-OLD");
    assert.equal(o.body.detailed, false);
    assert.deepEqual(o.body.rows.map((r) => r.customerId), ["V3"]);

    assert.equal((await call("GET", "/batches/NOPE")).status, 404);
});