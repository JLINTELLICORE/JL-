// Reads an uploaded customer file in the browser and prepares rows for the backend.
// The header-matching and value-cleaning rules are the ones the old UploadPanel used,
// moved here so the new upload screen can share them. The BACKEND still re-validates everything.

export const EXPECTED_COLS = [
    "customer_id", "name", "email", "phone", "city", "age", "employment_type",
    "monthly_income", "credit_score", "existing_products", "product_interest",
    "requested_amount", "website_visits", "website_time_seconds",
    "days_since_last_contact", "interest", "preferred_time", "lead_status",
    "propensity_score_demo", "propensity_tier_demo"
];
export const REQUIRED_COLS = ["name", "phone"];   // customer_id is strongly recommended (see warnings)
export const SUPPORTED_EXT = ["csv", "tsv", "txt", "json", "xlsx", "xls", "xlsm", "xlsb", "ods", "db", "sqlite", "sqlite3"];
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export const COLUMN_TYPES = {
    age: "age", credit_score: "credit", website_visits: "int",
    website_time_seconds: "int", days_since_last_contact: "int",
    monthly_income: "money", requested_amount: "money",
    propensity_score_demo: "percent"
};

const ALIASES = {
    customer_id: ["customerid", "customer_no", "customer_number", "cust_id", "client_id", "id"],
    name: ["customer_name", "full_name", "fullname", "client_name", "lead_name"],
    email: ["email_address", "e_mail", "mail", "email_id"],
    phone: ["phone_number", "mobile", "mobile_number", "mobile_no", "contact", "contact_number", "phone_no", "cell", "telephone"],
    city: ["location", "town"],
    employment_type: ["occupation", "job", "profession"],
    monthly_income: ["salary", "monthly_salary", "income"],
    propensity_score_demo: ["propensity", "propensity_score", "score"],
    propensity_tier_demo: ["propensity_tier", "tier"],
    preferred_time: ["preferred_call_time", "best_time", "call_time"],
    lead_status: ["status"]
};

const clean = (v) => String(v ?? "").trim();

export function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function normalizeKey(k) {
    return String(k ?? "")
        .replace(/^\uFEFF/, "")
        .trim()
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

export function canonicalOf(h) {
    const n = normalizeKey(h);
    if (EXPECTED_COLS.includes(n)) return n;
    return Object.keys(ALIASES).find((c) => ALIASES[c].includes(n)) || null;
}

function headerReport(rows) {
    const original = [...new Set(rows.flatMap((r) => Object.keys(r || {})))];
    const fixes = [];
    const unknown = [];
    const present = new Set();
    original.forEach((h) => {
        const canon = canonicalOf(h);
        if (!canon) unknown.push(h);
        else {
            present.add(canon);
            if (canon !== h) fixes.push({ from: h, to: canon });
        }
    });
    return {
        original,
        fixes,
        unknown,
        matched: present.size,
        missingRequired: REQUIRED_COLS.filter((c) => !present.has(c)),
        hasId: present.has("customer_id")
    };
}

function normalizeRow(raw) {
    const row = {};
    Object.keys(raw || {}).forEach((k) => {
        const key = normalizeKey(k);
        if (key) row[key] = raw[k];
    });
    Object.entries(ALIASES).forEach(([canonical, list]) => {
        if (row[canonical] !== undefined && clean(row[canonical]) !== "") return;
        for (const alt of list) {
            if (row[alt] !== undefined && clean(row[alt]) !== "") {
                row[canonical] = row[alt];
                break;
            }
        }
    });
    return row;
}

function coerce(type, raw) {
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
    if (isInt && !Number.isInteger(n)) return { value: Math.round(n), state: "fixed" };
    return { value: n, state: String(n) === s ? "ok" : "fixed" };
}

// notes: "rowIndex|column" -> { kind: "fixed" | "removed", from, to }
function cleanRows(rows) {
    const notes = {};
    const out = rows.map((row, i) => {
        const r = { ...row };
        Object.entries(COLUMN_TYPES).forEach(([col, type]) => {
            if (r[col] === undefined) return;
            const res = coerce(type, r[col]);
            if (res.state === "fixed") notes[`${i}|${col}`] = { kind: "fixed", from: String(r[col]), to: res.value };
            if (res.state === "invalid") notes[`${i}|${col}`] = { kind: "removed", from: String(r[col]) };
            if (res.state !== "ok") r[col] = res.value;
        });
        return r;
    });
    return { rows: out, notes };
}

async function readRows(file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();

    if (["xlsx", "xls", "xlsm", "xlsb", "ods"].includes(ext)) {
        const XLSX = await import("xlsx");
        const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
        if (!wb.SheetNames.length) throw new Error("This workbook has no sheets.");
        return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false });
    }

    if (["db", "sqlite", "sqlite3"].includes(ext)) {
        const initSqlJs = (await import("sql.js")).default;
        const wasmUrl = (await import("sql.js/dist/sql-wasm.wasm?url")).default;
        const SQL = await initSqlJs({ locateFile: () => wasmUrl });
        const db = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
        const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
        if (!tables.length) throw new Error("No tables found in this database file.");
        const names = tables[0].values.map((v) => v[0]);
        const table = names.find((n) => /customer|lead/i.test(n)) || names[0];
        const res = db.exec(`SELECT * FROM "${table}"`);
        if (!res.length) return [];
        const { columns, values } = res[0];
        return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
    }

    const text = await file.text();
    if (text.includes("\u0000")) {
        throw new Error("This file looks like a binary file. Use CSV, Excel (.xlsx / .xls), JSON, TSV or TXT.");
    }

    if (ext === "json" || /^\s*[[{]/.test(text)) {
        try {
            let data = JSON.parse(text);
            if (!Array.isArray(data)) {
                data = data.data || data.customers || data.leads || data.records || data.rows || Object.values(data);
            }
            if (Array.isArray(data)) return data;
        } catch {
            if (ext === "json") throw new Error("The JSON file is not valid JSON.");
        }
    }

    const Papa = (await import("papaparse")).default;
    const parsed = Papa.parse(text.replace(/^\uFEFF/, ""), {
        header: true,
        skipEmptyLines: true,
        delimitersToGuess: [",", "\t", ";", "|"]
    });
    return parsed.data;
}

/**
 * Reads + validates a file. Never throws.
 * ok:   { ok: true, rows, notes, warnings, headerFixes, unknownCols }
 * fail: { ok: false, issues: [..], foundCols? }
 */
export async function parseUploadFile(file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!SUPPORTED_EXT.includes(ext)) {
        return { ok: false, issues: [`.${ext || "?"} files are not supported. Upload a CSV or Excel file (.csv, .xlsx, .xls).`] };
    }
    if (file.size === 0) return { ok: false, issues: ["The file is empty (0 bytes)."] };
    if (file.size > MAX_FILE_BYTES) {
        return { ok: false, issues: [`The file is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_FILE_BYTES)}.`] };
    }

    let raw;
    try {
        raw = await readRows(file);
    } catch (e) {
        return { ok: false, issues: [e.message || "This file could not be read."] };
    }

    const objs = (Array.isArray(raw) ? raw : []).filter((r) => r && typeof r === "object");
    if (!objs.length) return { ok: false, issues: ["The file has a header but no data rows, or no readable rows."] };

    const report = headerReport(objs);
    const issues = [];
    if (report.missingRequired.length) {
        issues.push(`Required column(s) missing: ${report.missingRequired.join(", ")}.`);
    }
    if (report.matched < 3) {
        issues.push(`Only ${report.matched} column(s) match the expected format.`);
    }
    if (issues.length) return { ok: false, issues, foundCols: report.original };

    const warnings = [];
    if (!report.hasId) {
        warnings.push("No Customer ID column found. Customers will be matched by email or phone, which is less reliable. Add a customer_id column for exact matching.");
    }
    const { rows, notes } = cleanRows(objs.map(normalizeRow));
    return { ok: true, rows, notes, warnings, headerFixes: report.fixes, unknownCols: report.unknown };
}