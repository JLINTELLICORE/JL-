// Pure logic (no database access) for comparing an uploaded customer file with the
// customers that already exist. Used by routes/customerUpload.js and unit-tested in
// tests/customerDiff.test.js.

const FIELDS = {
    name: { label: "Name" },
    email: { label: "Email", type: "email" },
    phone: { label: "Phone", type: "phone" },
    city: { label: "Location" },
    age: { label: "Age", type: "age" },
    employment_type: { label: "Occupation" },
    monthly_income: { label: "Salary", type: "money" },
    credit_score: { label: "Credit Score", type: "credit" },
    existing_products: { label: "Existing Products" },
    product_interest: { label: "Product Interest" },
    requested_amount: { label: "Requested Amount", type: "money" },
    website_visits: { label: "Website Visits", type: "int" },
    website_time_seconds: { label: "Website Time (s)", type: "int" },
    days_since_last_contact: { label: "Days Since Last Contact", type: "int" },
    interest: { label: "Interest" },
    preferred_time: { label: "Preferred Time" },
    propensity_score_demo: { label: "Propensity Score", type: "percent" },
    propensity_tier_demo: { label: "Propensity Tier" },
    // --- schema change: compulsory flags ---
    has_credit_card: { label: "Has Credit Card", type: "bool" },
    has_fixed_deposit: { label: "Has Fixed Deposit", type: "bool" },
    has_loan: { label: "Has Loan", type: "bool" },
    // --- schema change: the nine detail fields (at least 6 must be valid) ---
    occupation_type: { label: "Occupation Type" },
    annual_income: { label: "Annual Income", type: "money" },
    tenure_years: { label: "Tenure (years)", type: "decimal" },
    credit_bureau_score: { label: "Credit Bureau Score", type: "credit" },
    avg_balance: { label: "Average Balance", type: "money" },
    fd_page_visits_30d: { label: "FD Page Visits (30 days)", type: "int" },
    salary_account: { label: "Salary Account", type: "bool" },
    bureau_max_dpd_12m: { label: "Bureau Max DPD (12 months)", type: "int" }
};

// Rules from the manager: these must always be present.
const COMPULSORY_FLAGS = ["has_credit_card", "has_fixed_deposit", "has_loan"];
// Of these nine, at least MIN_DETAIL_FIELDS must have a valid value (up to three may be missing).
const DETAIL_FIELDS = ["age", "occupation_type", "annual_income", "tenure_years", "credit_bureau_score",
    "avg_balance", "fd_page_visits_30d", "salary_account", "bureau_max_dpd_12m"];
const MIN_DETAIL_FIELDS = 6;

// Fields compared between the file and the database.
// customer_id is the match key; lead_status is a pipeline state owned by the CRM.
const COMPARE_FIELDS = Object.keys(FIELDS);

// Fields a manager may edit by hand (propensity is calculated, so it stays read-only).
const EDITABLE_FIELDS = COMPARE_FIELDS.filter(
    (f) => f !== "propensity_score_demo" && f !== "propensity_tier_demo"
);

// Field -> the camelCase mirror the existing app keeps inside Customer.details
const MIRRORS = {
    name: "name",
    email: "email",
    phone: "phone",
    preferred_time: "preferredTime",
    propensity_score_demo: "propensity",
    propensity_tier_demo: "propensityTier"
};

const clean = (v) => String(v ?? "").trim();
const digits = (v) => String(v ?? "").replace(/\D/g, "");
const NUMERIC = new Set(["age", "money", "credit", "int", "percent", "decimal"]);

// yes / no values for the flag fields. Returns { value: true|false|"", state: ok|empty|invalid }.
const BOOL_YES = new Set(["yes", "y", "true", "1"]);
const BOOL_NO = new Set(["no", "n", "false", "0"]);
function coerceBool(raw) {
    const s = clean(raw).toLowerCase();
    if (s === "") return { value: "", state: "empty" };
    if (BOOL_YES.has(s)) return { value: true, state: "ok" };
    if (BOOL_NO.has(s)) return { value: false, state: "ok" };
    return { value: "", state: "invalid" };
}

// Same rules as the browser-side checker, repeated here because the server must not trust the browser.
function coerceNumber(type, raw) {
    const s = clean(raw);
    if (s === "") return { value: "", state: "empty" };
    let t = s.replace(/[₹,\s]/g, "").replace(/^(rs\.?|inr)/i, "");
    if (type === "percent") t = t.replace(/%$/, "");
    const n = Number(t);
    if (t === "" || !Number.isFinite(n) || n < 0) return { value: "", state: "invalid" };
    if (type === "percent" && n > 100) return { value: "", state: "invalid" };
    if (type === "age" && n > 120) return { value: "", state: "invalid" };
    if (type === "credit" && n > 900) return { value: "", state: "invalid" };
    const isInt = type === "int" || type === "age" || type === "credit";
    return { value: isInt ? Math.round(n) : n, state: "ok" };
}

// A correct phone number has exactly 10 digits and starts with 6, 7, 8 or 9.
// A country code (+91, 91, 0091) or a leading 0 in front of it is ignored.
// Returns "" when the number is correct, otherwise the message to show.
function phoneProblem(raw) {
    const s = clean(raw);
    if (!s) return "Phone number is missing";
    if (/[^\d\s\-+().]/.test(s)) return "Phone number can only have digits";
    const local = digits(s).replace(/^(?:0091|091|91|0)(?=\d{10}$)/, "");
    if (local.length !== 10) return `Phone number must have 10 digits (this one has ${local.length})`;
    if (!/^[6-9]/.test(local)) return "Phone number must start with 6, 7, 8 or 9";
    return "";
}

// Validates and normalises one uploaded row. Returns { fields, errors, warnings, fieldErrors }.
// fieldErrors = { column: message } so the screen can mark the exact value that is wrong.
function cleanRow(raw) {
    const errors = [];
    const fieldErrors = {};
    const fail = (field, message) => {
        errors.push(message);
        fieldErrors[field] ||= message;
    };
    const warnings = [];
    const fields = {};
    const src = raw && typeof raw === "object" ? raw : {};

    const customerId = clean(src.customer_id);
    fields.customer_id = customerId;
    if (!customerId) fail("customer_id", "Customer ID is missing");

    // keep every canonical column plus any extra columns the file had
    Object.keys(src).forEach((k) => {
        if (k === "customer_id" || k === "id") return;
        fields[k] = src[k];
    });

    fields.name = clean(src.name);
    fields.email = clean(src.email).toLowerCase();
    fields.phone = clean(src.phone);

    if (!fields.name) fail("name", "Name is missing");
    else if (/\d/.test(fields.name) || !/\p{L}/u.test(fields.name)) fail("name", "Name must have letters only, no numbers");
    if (!fields.email) fail("email", "Email is missing");
    const phoneError = phoneProblem(fields.phone);
    if (phoneError) fail("phone", phoneError);
    ["city", "employment_type", "occupation_type"].forEach((f) => {
        const v = clean(src[f]);
        if (v && !/\p{L}/u.test(v)) fail(f, `${FIELDS[f].label} must be text, not a number`);
    });
    if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
        fail("email", "Email address is not valid");
    }

    // yes / no fields
    Object.keys(FIELDS).filter((f) => FIELDS[f].type === "bool").forEach((f) => {
        const r = coerceBool(src[f]);
        fields[f] = r.value;
        if (COMPULSORY_FLAGS.includes(f)) {
            if (r.state === "empty") fail(f, `${FIELDS[f].label} is missing (enter yes or no)`);
            else if (r.state === "invalid") fail(f, `${FIELDS[f].label} must be yes or no`);
        } else if (r.state === "invalid") {
            warnings.push(`${FIELDS[f].label} was not yes or no and was left blank`);
        }
    });

    COMPARE_FIELDS.forEach((f) => {
        const type = FIELDS[f].type;
        if (!NUMERIC.has(type) || fields[f] === undefined) return;
        const r = coerceNumber(type, fields[f]);
        if (r.state === "invalid") {
            if (type === "percent") fail(f, "Propensity score must be a number from 0 to 100");
            else warnings.push(`${FIELDS[f].label} was not a valid number and was left blank`);
        }
        fields[f] = r.value;
    });

    // at least MIN_DETAIL_FIELDS of the nine must hold a usable value
    const filled = DETAIL_FIELDS.filter((f) => fields[f] !== undefined && fields[f] !== null && fields[f] !== "");
    if (filled.length < MIN_DETAIL_FIELDS) {
        errors.push(`Only ${filled.length} of the 9 detail fields have a valid value; at least ${MIN_DETAIL_FIELDS} are needed`);
    }

    return { fields, errors, warnings, fieldErrors };
}

// Value in "comparison form" so that "70000", 70000 and "₹70,000" count as equal.
function norm(field, v) {
    const type = FIELDS[field]?.type;
    if (v === undefined || v === null) return "";
    if (type === "phone") {
        const d = digits(v);
        return d.length > 10 ? d.slice(-10) : d;
    }
    if (type === "email") return clean(v).toLowerCase();
    if (type === "bool") {
        const r = coerceBool(v);
        return r.state === "ok" ? String(r.value) : "";
    }
    if (NUMERIC.has(type)) {
        const r = coerceNumber(type, v);
        return r.state === "ok" ? String(r.value) : "";
    }
    return clean(v).toLowerCase().replace(/\s+/g, " ");
}

// Existing value of a field, read from the customer's saved document (falls back to DB columns).
function existingValue(existing, field) {
    const d = existing.details && typeof existing.details === "object" ? existing.details : {};
    if (d[field] !== undefined && d[field] !== null && d[field] !== "") return d[field];
    if (field === "name") return existing.name ?? "";
    if (field === "email") return existing.email ?? "";
    if (field === "phone") return existing.phone ?? "";
    if (field === "preferred_time") return existing.preferredCallTime ?? "";
    return "";
}

// Fields that differ. A blank value in the file never overwrites stored data - it is reported in `blanks`.
function compareFields(existing, incoming, fieldList = COMPARE_FIELDS) {
    const diffs = [];
    const blanks = [];
    fieldList.forEach((f) => {
        if (incoming[f] === undefined) return;
        const next = norm(f, incoming[f]);
        const prev = norm(f, existingValue(existing, f));
        if (next === "") {
            if (prev !== "") blanks.push(f);
            return;
        }
        if (next !== prev) {
            diffs.push({
                field: f,
                label: FIELDS[f].label,
                oldValue: existingValue(existing, f) === "" ? null : existingValue(existing, f),
                newValue: incoming[f]
            });
        }
    });
    return { diffs, blanks };
}

// Applies chosen fields onto a customer document, keeping the camelCase mirrors in sync.
function applyFields(doc, changes) {
    const next = { ...(doc || {}) };
    Object.entries(changes).forEach(([f, v]) => {
        next[f] = v;
        if (MIRRORS[f]) next[MIRRORS[f]] = v;
    });
    return next;
}

// Customer document for a NEW customer (same shape the old browser code produced).
function buildCustomerDoc(fields, id) {
    return {
        ...fields,
        id,
        customer_id: fields.customer_id || id,
        name: clean(fields.name),
        email: clean(fields.email).toLowerCase(),
        phone: clean(fields.phone),
        propensity: fields.propensity_score_demo ?? "",
        propensityTier: fields.propensity_tier_demo ?? "",
        preferredTime: fields.preferred_time ?? "",
        status: fields.lead_status ?? "",
        assignedTo: null,
        callbacks: 0
    };
}

// Columns of the Customer table (mirrors routes/customers.js toDb).
const str = (v) => (v === undefined || v === null || v === "" ? null : String(v));
const boolOrNull = (v) => {
    const r = coerceBool(v);
    return r.state === "ok" ? r.value : null;
};
const numOrNull = (v) => {
    const n = Number(v);
    return v === undefined || v === null || v === "" || !Number.isFinite(n) ? null : n;
};
function toColumns(doc, key) {
    return {
        externalId: key,
        name: str(doc.name) || "Unnamed",
        email: str(doc.email),
        phone: str(doc.phone),
        propensityScore: numOrNull(doc.propensity),
        propensityLevel: str(doc.interest),
        interest: str(doc.interest),
        preferredCallTime: str(doc.preferredTime),
        status: str(doc.status) || "New",
        hasCreditCard: boolOrNull(doc.has_credit_card) === true,
        hasFixedDeposit: boolOrNull(doc.has_fixed_deposit) === true,
        hasLoan: boolOrNull(doc.has_loan) === true,
        age: numOrNull(doc.age),
        occupationType: str(doc.occupation_type),
        annualIncome: numOrNull(doc.annual_income),
        tenureYears: numOrNull(doc.tenure_years),
        creditBureauScore: numOrNull(doc.credit_bureau_score),
        avgBalance: numOrNull(doc.avg_balance),
        fdPageVisits30d: numOrNull(doc.fd_page_visits_30d),
        salaryAccount: boolOrNull(doc.salary_account),
        bureauMaxDpd12m: numOrNull(doc.bureau_max_dpd_12m)
    };
}

// Only the DB columns that correspond to the fields that actually changed. Updating just these keeps
// columns owned by other modules (status, owner, lock, calculated propensity) untouched.
function columnsForPatch(patch) {
    const c = {};
    if ("name" in patch) c.name = str(patch.name) || "Unnamed";
    if ("email" in patch) c.email = str(patch.email) ? String(patch.email).toLowerCase() : null;
    if ("phone" in patch) c.phone = str(patch.phone);
    if ("preferred_time" in patch) c.preferredCallTime = str(patch.preferred_time);
    if ("interest" in patch) {
        c.interest = str(patch.interest);
        c.propensityLevel = str(patch.interest);
    }
    if ("propensity_score_demo" in patch) c.propensityScore = numOrNull(patch.propensity_score_demo);
    if ("has_credit_card" in patch) c.hasCreditCard = boolOrNull(patch.has_credit_card) === true;
    if ("has_fixed_deposit" in patch) c.hasFixedDeposit = boolOrNull(patch.has_fixed_deposit) === true;
    if ("has_loan" in patch) c.hasLoan = boolOrNull(patch.has_loan) === true;
    if ("age" in patch) c.age = numOrNull(patch.age);
    if ("occupation_type" in patch) c.occupationType = str(patch.occupation_type);
    if ("annual_income" in patch) c.annualIncome = numOrNull(patch.annual_income);
    if ("tenure_years" in patch) c.tenureYears = numOrNull(patch.tenure_years);
    if ("credit_bureau_score" in patch) c.creditBureauScore = numOrNull(patch.credit_bureau_score);
    if ("avg_balance" in patch) c.avgBalance = numOrNull(patch.avg_balance);
    if ("fd_page_visits_30d" in patch) c.fdPageVisits30d = numOrNull(patch.fd_page_visits_30d);
    if ("salary_account" in patch) c.salaryAccount = boolOrNull(patch.salary_account);
    if ("bureau_max_dpd_12m" in patch) c.bureauMaxDpd12m = numOrNull(patch.bureau_max_dpd_12m);
    return c;
}

function indexExisting(existingList) {
    const byId = new Map();
    const byEmail = new Map();
    const byPhone = new Map();
    existingList.forEach((e) => {
        const ids = [e.id, e.externalId, e.details?.customer_id].map((x) => clean(x).toLowerCase());
        ids.filter(Boolean).forEach((k) => byId.set(k, e));
        const em = clean(e.email || e.details?.email).toLowerCase();
        const ph = norm("phone", e.phone || e.details?.phone);
        if (em) byEmail.set(em, e);
        if (ph) byPhone.set(ph, e);
    });
    return { byId, byEmail, byPhone };
}

const display = (fields, id) => ({
    customerId: fields.customer_id || id || "",
    name: fields.name ?? "",
    phone: fields.phone ?? "",
    email: fields.email ?? "",
    salary: fields.monthly_income ?? "",
    occupation: fields.employment_type ?? "",
    location: fields.city ?? "",
    propensity: fields.propensity_score_demo ?? ""
});

// Classifies every uploaded row.
// status: new | unchanged | changed | conflict | duplicate | failed
function classifyRows(rows, existingList) {
    const idx = indexExisting(existingList);
    const seen = new Map(); // match key -> first rowNo that used it
    const seenFields = new Map(); // rowNo -> fields (to compare repeats)

    return rows.map((raw, i) => {
        const rowNo = i + 2; // header row + 1-based, same numbering the manager sees in Excel
        const { fields, errors, warnings, fieldErrors } = cleanRow(raw);
        const base = { rowNo, warnings, reasons: [], diffs: [], blanks: [], existing: null, matchedOn: null };

        if (errors.length) {
            return {
                ...base,
                status: "failed",
                reasons: errors,
                fieldErrors,
                display: display(fields),
                customerId: fields.customer_id || ""
            };
        }

        const cid = fields.customer_id.toLowerCase();
        const em = fields.email;
        const ph = norm("phone", fields.phone);

        // repeated inside the same file
        const keys = [cid && "id:" + cid, em && "em:" + em, "ph:" + ph].filter(Boolean);
        const firstSeen = keys.map((k) => seen.get(k)).find((v) => v !== undefined);
        if (firstSeen !== undefined) {
            const keyField = { id: "customer_id", em: "email", ph: "phone" };
            const prev = seenFields.get(firstSeen);
            const sameId = cid && clean(prev.customer_id).toLowerCase() === cid;
            const differs = sameId && compareFields({ details: prev }, fields).diffs.length > 0;
            return {
                ...base,
                status: differs ? "conflict" : "duplicate",
                reasons: [
                    differs
                        ? `Customer ID appears again in row ${firstSeen} with different information`
                        : `Repeated inside this file (same as row ${firstSeen})`
                ],
                conflictFields: keys.filter((k) => seen.has(k)).map((k) => keyField[k.slice(0, 2)]),
                display: display(fields),
                customerId: fields.customer_id || ""
            };
        }
        keys.forEach((k) => seen.set(k, rowNo));
        seenFields.set(rowNo, fields);

        const idHit = cid && idx.byId.get(cid);
        const emHit = em && idx.byEmail.get(em);
        const phHit = ph && idx.byPhone.get(ph);

        let match = null;
        let matchedOn = null;
        if (idHit) {
            match = idHit;
            matchedOn = "Customer ID";
        } else if (!cid && (emHit || phHit)) {
            match = emHit || phHit;
            matchedOn = emHit ? "Email" : "Phone";
        } else if (cid && (emHit || phHit)) {
            const other = emHit || phHit;
            // Name every clash at once. Reporting only the email made a row look unresolved
            // after the email was fixed, because the phone number still clashed.
            const who = (c) => `${c.name} (${c.id})`;
            const clash =
                emHit && phHit
                    ? emHit.id === phHit.id
                        ? `the email and phone number already belong to ${who(emHit)}. Fix the Customer ID, or change both the email and the phone number.`
                        : `the email already belongs to ${who(emHit)} and the phone number to ${who(phHit)}. Change both.`
                    : `the ${emHit ? "email" : "phone number"} already belongs to ${who(other)}. Fix the Customer ID or the ${emHit ? "email" : "phone number"}.`;
            return {
                ...base,
                status: "conflict",
                customerId: fields.customer_id,
                reasons: [`Customer ID is new, but ${clash}`],
                conflictFields: ["customer_id", emHit && "email", phHit && "phone"].filter(Boolean),
                display: display(fields),
                existing: { id: other.id, name: other.name }
            };
        }

        if (!match) {
            return { ...base, status: "new", customerId: fields.customer_id || "", display: display(fields) };
        }

        const { diffs, blanks } = compareFields(match, fields);

        // a changed email / phone must not collide with a different customer
        const collisions = [];
        for (const d of diffs) {
            const hit =
                d.field === "email"
                    ? idx.byEmail.get(norm("email", d.newValue))
                    : d.field === "phone"
                      ? idx.byPhone.get(norm("phone", d.newValue))
                      : null;
            if (hit && hit.id !== match.id) collisions.push({ d, hit });
        }
        if (collisions.length) {
            return {
                ...base,
                status: "conflict",
                customerId: match.id,
                matchedOn,
                reasons: [collisions.map(({ d, hit }) => `New ${d.label.toLowerCase()} already belongs to ${hit.name} (${hit.id})`).join(". ")],
                conflictFields: collisions.map(({ d }) => d.field),
                display: display(fields, match.id),
                existing: { id: match.id, name: match.name },
                diffs
            };
        }

        const result = {
            ...base,
            customerId: match.id,
            matchedOn,
            blanks,
            diffs,
            display: display({ ...fields, customer_id: match.id }, match.id),
            existing: { id: match.id, name: match.name }
        };
        if (blanks.length) {
            result.reasons = [`Blank in file, existing value kept: ${blanks.map((b) => FIELDS[b].label).join(", ")}`];
        }
        return { ...result, status: diffs.length ? "changed" : "unchanged", _fields: fields };
    });
}

module.exports = {
    FIELDS,
    COMPARE_FIELDS,
    EDITABLE_FIELDS,
    COMPULSORY_FLAGS,
    DETAIL_FIELDS,
    MIN_DETAIL_FIELDS,
    coerceBool,
    phoneProblem,
    cleanRow,
    norm,
    compareFields,
    existingValue,
    applyFields,
    buildCustomerDoc,
    toColumns,
    columnsForPatch,
    classifyRows,
    clean
};