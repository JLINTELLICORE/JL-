const test = require("node:test");
const assert = require("node:assert/strict");
const { classifyRows, cleanRow, compareFields, applyFields, toColumns, columnsForPatch } = require("../services/customerDiff");

// A row with the three flags and all nine detail fields filled (the rules need only 6).
const FULL = {
    has_credit_card: "yes", has_fixed_deposit: "no", has_loan: "yes",
    age: "30", occupation_type: "Salaried", annual_income: "600000", tenure_years: "3",
    credit_bureau_score: "720", avg_balance: "50000", fd_page_visits_30d: "5",
    salary_account: "yes", bureau_max_dpd_12m: "0"
};
const full = (o) => ({ ...FULL, ...o });

const existing = [
    { id: "C101", externalId: "C101", name: "Arun", email: "arun@x.com", phone: "+91 9000000001",
      details: { ...full({}), customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "+91 9000000001", monthly_income: 20000, city: "Chennai", status: "Contacted" } },
    { id: "C102", externalId: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002",
      details: { ...full({}), customer_id: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", monthly_income: 35000 } }
];

test("the Arun / Priya / Vikram scenario", () => {
    const r = classifyRows([
        full({ customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", monthly_income: "70000", city: "Chennai" }),
        full({ customer_id: "C102", name: "Priya", email: "priya@x.com", phone: "9000000002", monthly_income: "₹35,000" }),
        full({ customer_id: "C103", name: "Vikram", email: "v@x.com", phone: "9000000003", monthly_income: 45000 })
    ], existing);
    assert.deepEqual(r.map(x => x.status), ["changed", "unchanged", "new"]);
    assert.equal(r[0].diffs.length, 1);                       // phone "+91 9000000001" == "9000000001" is NOT a change
    assert.equal(r[0].diffs[0].field, "monthly_income");
    assert.equal(r[0].diffs[0].oldValue, 20000);
    assert.equal(r[0].diffs[0].newValue, 70000);
});

test("every field is compared, not just salary", () => {
    const r = classifyRows([full({ customer_id: "C101", name: "Arun K", email: "arun@x.com", phone: "9000000001", city: "Pune", monthly_income: 20000 })], existing);
    assert.deepEqual(r[0].diffs.map(d => d.field).sort(), ["city", "name"]);
});

test("blank cells never overwrite stored data", () => {
    const r = classifyRows([full({ customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", city: "" })], existing);
    assert.equal(r[0].status, "unchanged");
    assert.ok(r[0].blanks.includes("city"));
});

test("matches case-insensitively on Customer ID", () => {
    assert.equal(classifyRows([full({ customer_id: "c102", name: "Priya", email: "priya@x.com", phone: "9000000002" })], existing)[0].customerId, "C102");
});

test("Customer ID is compulsory: a row without it fails (no fallback to email/phone)", () => {
    const r = classifyRows([full({ name: "Priya", email: "PRIYA@x.com", phone: "123456789" })], existing)[0];
    assert.equal(r.status, "failed");
    assert.match(r.reasons.join(), /Customer ID is missing/);
});

test("new Customer ID but phone owned by someone else -> conflict", () => {
    const r = classifyRows([full({ customer_id: "C900", name: "Dup", email: "dup@x.com", phone: "9000000002" })], existing)[0];
    assert.equal(r.status, "conflict");
});

test("changing email to another customer's email -> conflict", () => {
    const r = classifyRows([full({ customer_id: "C101", name: "Arun", phone: "9000000001", email: "priya@x.com" })], existing)[0];
    assert.equal(r.status, "conflict");
});

test("repeated rows inside one file", () => {
    const r = classifyRows([
        full({ customer_id: "N1", name: "A", email: "n1@x.com", phone: "9111111111" }),
        full({ customer_id: "N1", name: "A", email: "n1@x.com", phone: "9111111111" }),
        full({ customer_id: "N1", name: "A2", email: "n1@x.com", phone: "9111111112" })
    ], existing);
    assert.deepEqual(r.map(x => x.status), ["new", "duplicate", "conflict"]);
});

test("invalid rows fail with reasons", () => {
    const r = classifyRows([
        full({ customer_id: "X", name: "", email: "x@x.com", phone: "12" }),
        full({ customer_id: "Y", name: "Z", phone: "9222222222", email: "bad" })
    ], existing);
    assert.equal(r[0].status, "failed");
    assert.match(r[0].reasons.join(), /Name is missing/);
    assert.match(r[1].reasons.join(), /Email/);
});

// ---- schema rules (manager's request) ----

test("compulsory: email and phone must be present", () => {
    assert.match(cleanRow(full({ customer_id: "A1", name: "A", phone: "9000000009" })).errors.join(), /Email is missing/);
    assert.match(cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com" })).errors.join(), /Phone number is missing/);
});

test("compulsory: each flag must be yes/no and cannot be blank", () => {
    const blank = cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", has_loan: "" })).errors.join();
    assert.match(blank, /Has Loan is missing/);
    const bad = cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", has_loan: "maybe" })).errors.join();
    assert.match(bad, /Has Loan must be yes or no/);
});

test("yes / no values become booleans", () => {
    const f = cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", has_loan: "Yes", has_fixed_deposit: "0" })).fields;
    assert.equal(f.has_loan, true);
    assert.equal(f.has_fixed_deposit, false);
    assert.equal(f.has_credit_card, true);
});

test("all nine, or six of nine, are fine; five of nine is rejected", () => {
    assert.deepEqual(cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009" })).errors, []);

    const three_missing = full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", avg_balance: "", tenure_years: "", credit_bureau_score: "" });
    assert.deepEqual(cleanRow(three_missing).errors, [], "three blank detail fields are allowed");

    const four_missing = full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", avg_balance: "", tenure_years: "", credit_bureau_score: "", age: "" });
    assert.match(cleanRow(four_missing).errors.join(), /Only 5 of the 9 detail fields/);
});

test("an invalid number counts as missing for the 6-of-9 rule", () => {
    const r = cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009",
        annual_income: "unknown", avg_balance: "xyz", tenure_years: "", credit_bureau_score: "", age: "" }));
    assert.match(r.errors.join(), /Only 4 of the 9 detail fields/);
});

test("salary account = no still counts as a filled detail field", () => {
    const r = cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", salary_account: "no", age: "", avg_balance: "", tenure_years: "" }));
    assert.deepEqual(r.errors, []);
    assert.equal(r.fields.salary_account, false);
});

test("a changed detail field is reported as a change, so history records it", () => {
    const r = classifyRows([full({ customer_id: "C101", name: "Arun", email: "arun@x.com", phone: "9000000001", city: "Chennai", monthly_income: 20000, annual_income: "900000" })], existing);
    assert.equal(r[0].status, "changed");
    assert.deepEqual(r[0].diffs.map(d => d.field), ["annual_income"]);
    assert.equal(r[0].diffs[0].oldValue, "600000", "previous value is kept for history");
});

test("new and updated customers map the new columns", () => {
    const row = cleanRow(full({ customer_id: "A1", name: "A", email: "a@x.com", phone: "9000000009", annual_income: "600000" })).fields;
    const cols = toColumns({ ...row, name: "A" }, "A1");
    assert.equal(cols.hasLoan, true);
    assert.equal(cols.hasFixedDeposit, false);
    assert.equal(cols.annualIncome, 600000);
    assert.equal(cols.occupationType, "Salaried");
    const patch = columnsForPatch({ has_loan: false, annual_income: 700000 });
    assert.equal(patch.hasLoan, false);
    assert.equal(patch.annualIncome, 700000);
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