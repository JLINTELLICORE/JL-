// Reads an uploaded customer file in the browser and prepares rows for the backend.
// The header-matching and value-cleaning rules are the ones the old UploadPanel used,
// moved here so the new upload screen can share them. The BACKEND still re-validates everything.

export const EXPECTED_COLS = [
    "customer_id", "name", "email", "phone", "city", "age", "employment_type",
    "monthly_income", "credit_score", "existing_products", "product_interest",
    "requested_amount", "website_visits", "website_time_seconds",
    "days_since_last_contact", "interest", "preferred_time", "lead_status",
    "propensity_score_demo", "propensity_tier_demo",
    // schema change: compulsory flags + the nine detail fields
    "has_credit_card", "has_fixed_deposit", "has_loan",
    "occupation_type", "annual_income", "tenure_years", "credit_bureau_score",
    "avg_balance", "fd_page_visits_30d", "salary_account", "bureau_max_dpd_12m"
];
export const REQUIRED_COLS = ["customer_id", "name", "email", "phone", "has_credit_card", "has_fixed_deposit", "has_loan"];
export const SUPPORTED_EXT = ["csv", "tsv", "txt", "json", "xlsx", "xls", "xlsm", "xlsb", "ods", "db", "sqlite", "sqlite3"];
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export const COLUMN_TYPES = {
    age: "age", credit_score: "credit", website_visits: "int",
    website_time_seconds: "int", days_since_last_contact: "int",
    monthly_income: "money", requested_amount: "money",
    propensity_score_demo: "percent",
    annual_income: "money", avg_balance: "money", tenure_years: "decimal",
    credit_bureau_score: "credit", fd_page_visits_30d: "int", bureau_max_dpd_12m: "int",
    salary_account: "bool", has_credit_card: "bool", has_fixed_deposit: "bool", has_loan: "bool"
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
                delete row[alt]; // keep one cleaned copy, not a second raw one
                break;
            }
        }
    });
    return row;
}

// ---------------------------------------------------------------
// PREPROCESSING
// Every cleaner returns { value, state, why }.
// state: ok (untouched) | fixed (cleaned) | removed (unusable, left blank)
// `why` is the sentence shown when the manager hovers the value.
// ---------------------------------------------------------------
const PLACEHOLDERS = new Set(["n/a", "#n/a", "null", "undefined", "nil", "nan", "-", "--", "—"]);
const MULTIPLIER = { k: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7 };
const FULL_NAME = { k: "thousand", l: "lakh", lac: "lakh", lacs: "lakh", lakh: "lakh", lakhs: "lakh", cr: "crore", crore: "crore", crores: "crore" };

// Invisible characters, non-breaking spaces and the leading ' Excel uses to force text
const tidy = (v) =>
    String(v ?? "")
        .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
        .replace(/[\u00A0\u202F]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^'(?=\S)/, "");

const joinParts = (parts) =>
    parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

function coerce(type, raw) {
    const s = tidy(raw);
    if (s === "") return { value: "", state: "ok" };
    if (PLACEHOLDERS.has(s.toLowerCase())) return { value: "", state: "removed", why: "Placeholder text, left blank" };

    if (type === "bool") {
        const t = s.toLowerCase();
        if (["yes", "y", "true", "1"].includes(t)) return { value: "yes", state: t === "yes" ? "ok" : "fixed", why: "Read as yes" };
        if (["no", "n", "false", "0"].includes(t)) return { value: "no", state: t === "no" ? "ok" : "fixed", why: "Read as no" };
        // keep the raw text so the server can say exactly what is wrong (required flags are rejected there)
        return { value: s, state: "removed", why: "Not yes or no. Enter yes or no" };
    }

    const removed = [];
    let extra = "";
    let t = s.toLowerCase();
    const strip = (pattern, label) => {
        const next = t.replace(pattern, "");
        if (next !== t) {
            t = next;
            if (label && !removed.includes(label)) removed.push(label);
        }
    };

    if (type === "money") {
        // Another currency must not be saved as if it were rupees.
        // (Â, Ã and â mark a broken ₹, which can itself contain a € sign.)
        if (/[$€£¥]|usd|eur|gbp|aed/.test(t) && !/[âãÂÃ]/.test(t)) {
            return { value: "", state: "removed", why: "Not in rupees, left blank" };
        }
        strip(/₹|₨|रु\.?/g, "₹ symbol");
        strip(/^\s*(rs\.?|inr|rupees?)|(rs\.?|inr|rupees?|only)\s*$/g, "Rs / INR");
        // ₹ turns into signs like â‚¹, ?, □ or � when a file is saved in the wrong format
        t = t.trim();
        strip(/^[^a-z0-9.-]+(?=[\d.])/, "broken ₹ symbol");
        strip(/\s*(\/\s*|per\s*)(month|mo)\.?$|\s*p\.?m\.?$/, "“per month”");
        strip(/\/-\s*$/, "“/-”");
        strip(/\s*(rs\.?|inr|rupees?)\s*$/, "Rs / INR");
    }
    strip(/,/g, "commas");
    if (type === "percent") strip(/\s*%$/, "% sign");
    strip(/\s/g, "spaces");

    let factor = 1;
    if (type === "money") {
        const m = t.match(/^(\d*\.?\d+)(k|lakhs?|lacs?|l|crores?|cr)$/);
        if (m) {
            t = m[1];
            factor = MULTIPLIER[m[2]];
            extra = `Converted ${FULL_NAME[m[2]]} to a full number`;
        }
    }

    const n = t === "" ? NaN : Math.round(Number(t) * factor * 1e6) / 1e6;
    if (!Number.isFinite(n) || n < 0) return { value: "", state: "removed", why: "Not a valid number, left blank" };
    const max = { percent: 100, age: 120, credit: 900 }[type];
    if (max !== undefined && n > max) return { value: "", state: "removed", why: `More than ${max}, left blank` };

    const isInt = type === "int" || type === "age" || type === "credit";
    const value = isInt ? Math.round(n) : n;
    if (String(value) === String(raw ?? "")) return { value, state: "ok" };

    const why = [
        removed.length ? `Removed ${joinParts(removed)}` : "",
        extra,
        value !== n ? "Rounded to a whole number" : ""
    ].filter(Boolean).join(". ");
    return { value, state: "fixed", why: why || "Tidied the number format" };
}

function cleanPhone(raw) {
    const s = tidy(raw);
    if (s === "") return { value: "", state: "ok" };
    if (PLACEHOLDERS.has(s.toLowerCase())) return { value: "", state: "removed", why: "Placeholder text, left blank" };

    // Excel sometimes shortens long numbers to 9.35686E+09. Recover it only if no digit was lost.
    if (/^\d(\.\d+)?e\+?\d+$/i.test(s)) {
        const mantissa = s.toLowerCase().split("e")[0].replace(/\D/g, "");
        return mantissa.length >= 10
            ? { value: String(Number(s)), state: "fixed", why: "Restored from Excel’s short number format" }
            : { value: "", state: "removed", why: "Excel shortened this number and lost digits. Type the full number" };
    }

    const noDecimal = s.replace(/\.0$/, "");
    if (/[a-z/;,]/i.test(noDecimal)) return { value: s, state: s === String(raw) ? "ok" : "fixed", why: "Removed extra spaces" };

    const plus = noDecimal.startsWith("+");
    let digits = noDecimal.replace(/\D/g, "");
    const parts = [];
    if (/[\s\-().]/.test(noDecimal)) parts.push("spaces/dashes");

    let local = null;
    if (/^0091\d{10}$/.test(digits)) local = digits.slice(4);
    else if (/^091\d{10}$/.test(digits)) local = digits.slice(3);
    else if (/^91\d{10}$/.test(digits) && (plus || /^91[6-9]/.test(digits))) local = digits.slice(2);
    if (local) {
        digits = local;
        parts.push("country code +91");
    } else if (/^0\d{10}$/.test(digits)) {
        digits = digits.slice(1);
        parts.push("leading 0");
    }

    const value = plus && !local ? `+${digits}` : digits;
    if (value === String(raw)) return { value, state: "ok" };
    return { value, state: "fixed", why: parts.length ? `Removed ${joinParts(parts)}` : "Tidied the phone number" };
}

// Same rule as phoneProblem in backend/services/customerDiff.js.
// "" = correct, otherwise the message to show.
export function phoneProblem(raw) {
    const s = clean(raw);
    if (!s) return "Phone number is missing";
    if (/[^\d\s\-+().]/.test(s)) return "Phone number can only have digits";
    const local = s.replace(/\D/g, "").replace(/^(?:0091|091|91|0)(?=\d{10}$)/, "");
    if (local.length !== 10) return `Phone number must have 10 digits (this one has ${local.length})`;
    if (!/^[6-9]/.test(local)) return "Phone number must start with 6, 7, 8 or 9";
    return "";
}

function cleanEmail(raw) {
    const s = tidy(raw);
    if (s === "") return { value: "", state: "ok" };
    if (PLACEHOLDERS.has(s.toLowerCase())) return { value: "", state: "removed", why: "Placeholder text, left blank" };
    const value = s.replace(/^mailto:/i, "").replace(/\s/g, "").replace(/[,;.]+$/, "").toLowerCase();
    if (value === String(raw)) return { value, state: "ok" };
    const caseOnly = value === String(raw).toLowerCase();
    return { value, state: "fixed", why: caseOnly ? "Changed to lowercase" : "Removed spaces and extra characters" };
}

function cleanText(raw, column) {
    const original = String(raw ?? "");
    let value = tidy(original);
    if (value === "") return { value: "", state: "ok" };
    if (column !== "customer_id" && PLACEHOLDERS.has(value.toLowerCase())) {
        return { value: "", state: "removed", why: "Placeholder text, left blank" };
    }
    const parts = value !== original ? ["Removed extra spaces or hidden characters"] : [];
    const oneCase = value === value.toUpperCase() || value === value.toLowerCase();
    if ((column === "name" || column === "city") && value.length > 3 && oneCase) {
        const cased = value.toLowerCase().replace(/(^|[\s.\-'(])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase());
        if (cased !== value) {
            value = cased;
            parts.push("Corrected capital letters");
        }
    }
    return parts.length ? { value, state: "fixed", why: parts.join(". ") } : { value, state: "ok" };
}

// Cleans one row. notes: column -> { kind: "fixed" | "removed", from, to, why }
export function preprocessRow(row) {
    const out = { ...row };
    const notes = {};
    EXPECTED_COLS.forEach((col) => {
        if (out[col] === undefined || out[col] === null) return;
        const raw = out[col];
        const res = COLUMN_TYPES[col] ? coerce(COLUMN_TYPES[col], raw)
            : col === "phone" ? cleanPhone(raw)
            : col === "email" ? cleanEmail(raw)
            : cleanText(raw, col);
        out[col] = res.value;
        if (res.state !== "ok") notes[col] = { kind: res.state, from: String(raw), to: res.value, why: res.why };
    });
    return { row: out, notes };
}

// notes: "rowIndex|column" -> { kind, from, to, why }
function cleanRows(rows) {
    const notes = {};
    const out = rows.map((raw, i) => {
        const res = preprocessRow(raw);
        Object.entries(res.notes).forEach(([col, note]) => { notes[`${i}|${col}`] = note; });
        return res.row;
    });
    return { rows: out, notes };
}

// Excel saves text files as UTF-8, UTF-16 ("Unicode Text") or Windows-1252 (plain "CSV").
// Reading them all as UTF-8 is what turns ₹ and accented letters into odd symbols.
async function readText(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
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

    const text = await readText(file);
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