const test = require("node:test");
const assert = require("node:assert/strict");
const { classifyRows, cleanRow, compareFields, applyFields } = require("../services/customerDiff");

const existing = [
    { id: "C101", externalId: "C101", name: "Arun", email: "arun@x.com", phone: "+91 9000000001",
      details: { customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "+91 9000000001", monthly_income: 20000, city: "Chennai", status: "Contacted" } },
    { id: "C102", externalId: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002",
      details: { customer_id: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", monthly_income: 35000 } }
];

test("the Arun / Priya / Vikram scenario", () => {
    const r = classifyRows([
        { customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", monthly_income: "70000", city: "Chennai" },
        { customer_id: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", monthly_income: "₹35,000" },
        { customer_id: "C103", name: "Vikram", email: "v@x.com", phone: "9000000003", monthly_income: 45000 }
    ], existing);
    assert.deepEqual(r.map(x => x.status), ["changed", "unchanged", "new"]);
    assert.equal(r[0].diffs.length, 1);                       // phone "+91 9000000001" == "9000000001" is NOT a change
    assert.equal(r[0].diffs[0].field, "monthly_income");
    assert.equal(r[0].diffs[0].oldValue, 20000);
    assert.equal(r[0].diffs[0].newValue, 70000);
});

test("every field is compared, not just salary", () => {
    const r = classifyRows([{ customer_id: "C101", name: "Arun K", email: "arun@x.com", phone: "9000000001", city: "Pune", monthly_income: 20000 }], existing);
    assert.deepEqual(r[0].diffs.map(d => d.field).sort(), ["city", "name"]);
});

test("blank cells never overwrite stored data", () => {
    const r = classifyRows([{ customer_id: "C101", name: "Arun", phone: "9000000001", city: "" }], existing);
    assert.equal(r[0].status, "unchanged");
    assert.ok(r[0].blanks.includes("city"));
});

test("matches case-insensitively on Customer ID", () => {
    assert.equal(classifyRows([{ customer_id: "c102", name: "Priya", phone: "9000000002" }], existing)[0].customerId, "C102");
});

test("no Customer ID -> falls back to email/phone, flagged as such", () => {
    const r = classifyRows([{ name: "Priya", email: "PRIYA@x.com", phone: "123456789" }], existing)[0];
    assert.equal(r.matchedOn, "Email");
    assert.equal(r.customerId, "C102");
});

test("new Customer ID but phone owned by someone else -> conflict", () => {
    const r = classifyRows([{ customer_id: "C900", name: "Dup", phone: "9000000002" }], existing)[0];
    assert.equal(r.status, "conflict");
});

test("changing email to another customer's email -> conflict", () => {
    const r = classifyRows([{ customer_id: "C101", name: "Arun", phone: "9000000001", email: "priya@x.com" }], existing)[0];
    assert.equal(r.status, "conflict");
});

test("repeated rows inside one file", () => {
    const r = classifyRows([
        { customer_id: "N1", name: "A", phone: "9111111111" },
        { customer_id: "N1", name: "A", phone: "9111111111" },
        { customer_id: "N1", name: "A2", phone: "9111111112" }
    ], existing);
    assert.deepEqual(r.map(x => x.status), ["new", "duplicate", "conflict"]);
});

test("invalid rows fail with reasons", () => {
    const r = classifyRows([{ customer_id: "X", name: "", phone: "12" }, { customer_id: "Y", name: "Z", phone: "9222222222", email: "bad" }], existing);
    assert.equal(r[0].status, "failed");
    assert.match(r[0].reasons.join(), /Name is missing/);
    assert.match(r[1].reasons.join(), /Email/);
});

test("applyFields keeps camelCase mirrors in sync and leaves other data alone", () => {
    const doc = applyFields(existing[0].details, { phone: "9999999999", monthly_income: 70000 });
    assert.equal(doc.phone, "9999999999");
    assert.equal(doc.monthly_income, 70000);
    assert.equal(doc.status, "Contacted");
});

test("compareFields works on DB columns when details are empty", () => {
    const { diffs } = compareFields({ name: "Old", phone: "9000000000", details: null }, { name: "New", phone: "9000000000" });
    assert.deepEqual(diffs.map(d => d.field), ["name"]);
});