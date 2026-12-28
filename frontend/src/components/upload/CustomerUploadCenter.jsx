import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
    UploadCloud, FileSpreadsheet, Check, X, AlertTriangle, XCircle, Users, UserPlus, UserCheck,
    RefreshCw, Equal, SkipForward, Pencil, Search, ChevronUp, ChevronDown, ChevronLeft, ChevronRight,
    ArrowRight, Download, Loader2, ShieldAlert, Copy, History, Layers, Eye, CheckCircle2, MinusCircle
} from "lucide-react";
import API from "../../api";
import { flushSync, refreshFromDatabase } from "../../dataSync";
import UploadBatchViewer from "./UploadBatchViewer";
import { parseUploadFile, preprocessRow, phoneProblem, formatBytes, canonicalOf, EXPECTED_COLS, REQUIRED_COLS } from "./parseUpload";

// ------------------------------------------------------------------ helpers
const STEPS = ["File Selected", "File Validation", "Duplicate Detection", "Review Changes", "Customer Score", "Upload Completed"];
const PAGE_SIZE = 10;
const MAX_LISTED = 200;          // rows listed in the green result panel (the table always has all of them)
const SCORE_STEP_MS = 900;       // "Customer Score" is a visual step only, nothing is calculated here

const PROBLEM_STATUSES = ["conflict", "duplicate", "failed"];
const RESOLVED_TEXT = {
    new: "Will be added as a new customer",
    changed: "Matches an existing customer. Choose what to do above",
    unchanged: "Matches an existing customer, nothing to change"
};
const COLUMN_LABELS = {
    customer_id: "Customer ID", name: "Name", email: "Email", phone: "Phone", city: "Location", age: "Age",
    employment_type: "Occupation", monthly_income: "Salary", credit_score: "Credit score", existing_products: "Existing products",
    product_interest: "Product interest", requested_amount: "Requested amount", website_visits: "Website visits",
    website_time_seconds: "Website time (s)", days_since_last_contact: "Days since last contact", interest: "Interest",
    preferred_time: "Preferred time", lead_status: "Lead status", propensity_score_demo: "Propensity", propensity_tier_demo: "Propensity tier"
};

const STATUS_META = {
    new:       { label: "New",         cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    unchanged: { label: "Unchanged",   cls: "bg-slate-100 text-slate-600 border-slate-200" },
    changed:   { label: "Changed",     cls: "bg-amber-50 text-amber-700 border-amber-200" },
    conflict:  { label: "Conflict",    cls: "bg-orange-50 text-orange-700 border-orange-200" },
    duplicate: { label: "Duplicate",   cls: "bg-slate-100 text-slate-500 border-slate-200" },
    failed:    { label: "Invalid",     cls: "bg-rose-50 text-rose-700 border-rose-200" },
    // after the upload has been saved
    added:     { label: "Added",       cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    updated:   { label: "Updated",     cls: "bg-blue-50 text-blue-700 border-blue-200" },
    kept:      { label: "Kept as is",  cls: "bg-slate-100 text-slate-600 border-slate-200" },
    skipped:   { label: "Skipped",     cls: "bg-slate-100 text-slate-500 border-slate-200" }
};

const MONEY_FIELDS = new Set(["monthly_income", "requested_amount"]);
const FIELD_OF_COLUMN = {
    name: "name", phone: "phone", email: "email", salary: "monthly_income",
    occupation: "employment_type", location: "city", propensity: "propensity_score_demo"
};

// Plain number, exactly as it is saved: no ₹ and no commas (the file is preprocessed to this form)
const fmtMoney = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? v : String(Number(v)));
const fmtValue = (field, v) => {
    if (v === null || v === undefined || v === "") return "—";
    return MONEY_FIELDS.has(field) ? fmtMoney(v) : String(v);
};
const fmtDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const fmtDateTime = (d) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Older batches have no createdAt; their date is encoded in the ID (UPL-YYYYMMDD-HHMMSS-XXXX).
const batchDate = (b) => {
    if (b.createdAt) return fmtDateTime(b.createdAt);
    const t = String(b.id).match(/^UPL-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
    return t ? `${t[3]}-${t[2]}-${t[1]} ${t[4]}:${t[5]}` : "—";
};
const apiError = (e, fallback) => e?.response?.data?.message || e?.message || fallback;

// ------------------------------------------------------------------ stepper
function Stepper({ states }) {
    return (
        <ol className="flex items-start w-full min-w-[34rem]" aria-label="Upload progress">
            {STEPS.map((label, i) => {
                const st = states[i]; // pending | active | done | failed
                const last = i === STEPS.length - 1;
                const circle =
                    st === "done" ? "bg-blue-600 border-blue-600 text-white"
                    : st === "active" ? "bg-white border-blue-600 text-blue-600 ring-4 ring-blue-100"
                    : st === "failed" ? "bg-rose-600 border-rose-600 text-white"
                    : "bg-white border-slate-300 text-slate-400";
                return (
                    <li key={label} className={`flex items-start ${last ? "" : "flex-1"}`}>
                        <div className="flex flex-col items-center w-20 sm:w-28 shrink-0">
                            <div className={`h-9 w-9 rounded-full border-2 flex items-center justify-center text-sm font-bold transition-all duration-300 ${circle}`}>
                                {st === "done" ? <Check size={18} strokeWidth={3} />
                                    : st === "failed" ? <X size={18} strokeWidth={3} />
                                    : st === "active" ? <Loader2 size={16} className="animate-spin" />
                                    : i + 1}
                            </div>
                            <span className={`mt-2 text-[11px] sm:text-xs font-semibold text-center leading-tight ${
                                st === "pending" ? "text-slate-400" : st === "failed" ? "text-rose-600" : "text-slate-800"}`}>
                                {label}
                            </span>
                        </div>
                        {!last && (
                            <div className="flex-1 h-1 mt-4 -mx-4 sm:-mx-6 rounded-full bg-slate-200 overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all duration-500 ${st === "failed" ? "bg-rose-500" : "bg-blue-600"}`}
                                    style={{ width: st === "done" ? "100%" : "0%" }}
                                />
                            </div>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

// ------------------------------------------------------------------ hover popover
function Popover({ anchor, width = 288, children }) {
    if (!anchor) return null;
    const r = anchor.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    const above = r.top > window.innerHeight / 2;
    const style = { left, width, ...(above ? { bottom: window.innerHeight - r.top + 8 } : { top: r.bottom + 8 }) };
    return createPortal(
        <div role="tooltip" style={style} className="fixed z-[90] rounded-xl bg-slate-900 text-white shadow-2xl p-3 text-xs text-left font-sans cb-pop pointer-events-none">
            {children}
        </div>,
        document.body
    );
}

// Shows `tip` while the mouse is over (or keyboard focus is on) the children
function Hover({ tip, className = "", width, label, children }) {
    const [anchor, setAnchor] = useState(null);
    return (
        <span
            tabIndex={0}
            aria-label={label}
            onMouseEnter={(e) => setAnchor(e.currentTarget)}
            onMouseLeave={() => setAnchor(null)}
            onFocus={(e) => setAnchor(e.currentTarget)}
            onBlur={() => setAnchor(null)}
            className={`cursor-help ${className}`}
        >
            {children}
            <Popover anchor={anchor} width={width}>{tip}</Popover>
        </span>
    );
}

// What preprocessing did to one value
function CleanedNote({ note, label }) {
    return (
        <div>
            {label && <p className="font-semibold text-sm">{label}</p>}
            <p className="mt-0.5 text-slate-300 break-words">In your file: <span className="text-rose-300 font-medium">{note.from}</span></p>
            <p className="text-slate-300 break-words">Cleaned to: <span className="text-emerald-300 font-medium">{note.to === "" ? "(blank)" : String(note.to)}</span></p>
            <p className="mt-1 text-[11px] text-slate-400">{note.why}</p>
        </div>
    );
}

const CleanedTitle = ({ children = "Cleaned automatically" }) => (
    <div className="flex items-center gap-1.5 font-bold text-sky-300 mb-2">{children}</div>
);

function ChangeHistory({ entries }) {
    return (
        <>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-300 mb-2">
                <History size={12} /> Change history
            </div>
            <div className="space-y-3">
                {entries.map((e, i) => (
                    <div key={i}>
                        <p className="font-semibold text-sm">{e.label}</p>
                        <p className="mt-0.5 text-slate-300">Previous Value: <span className="text-rose-300 font-medium">{fmtValue(e.field, e.oldValue)}</span></p>
                        <p className="text-slate-300">Updated Value: <span className="text-emerald-300 font-medium">{fmtValue(e.field, e.newValue)}</span></p>
                        <p className="mt-1 text-[11px] text-slate-400">
                            {e.pending ? "Pending – not saved yet" : `Updated On: ${fmtDate(e.createdAt)}`}
                            {e.changedByName ? ` · ${e.changedByName}` : ""}
                        </p>
                    </div>
                ))}
            </div>
        </>
    );
}

function Cell({ value, field, history, pending, notes, errors }) {
    // A wrong value is never shown like a normal one: red box, with the reason under it.
    const problem = errors?.[field];
    if (problem) {
        return (
            <span className="block">
                <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-100 px-1.5 py-0.5 font-medium text-rose-800">
                    <XCircle size={13} className="shrink-0" /> {fmtValue(field, value)}
                </span>
                <span className="mt-1 block max-w-[180px] whitespace-normal text-xs leading-snug text-rose-700">{problem}</span>
            </span>
        );
    }
    const entries = [...(pending || []), ...(history || [])].filter((h) => h.field === field);
    const note = notes?.[field];
    const text = fmtValue(field, value);
    if (!entries.length && !note) return <span className={text === "—" ? "text-slate-300" : ""}>{text}</span>;

    const look = pending?.some((p) => p.field === field)
        ? "rounded-md px-1.5 py-0.5 border-b-2 border-dashed bg-amber-100 border-amber-400 text-amber-900"
        : entries.length
        ? "rounded-md px-1.5 py-0.5 border-b-2 border-dashed bg-blue-50 border-blue-400 text-blue-900"
        : note.kind === "removed"
        ? "border-b-2 border-dotted border-rose-400"
        : "border-b-2 border-dotted border-sky-400";
    return (
        <Hover
            className={look}
            tip={
                <div className="space-y-3">
                    {entries.length > 0 && <div><ChangeHistory entries={entries} /></div>}
                    {note && <div><CleanedTitle /><CleanedNote note={note} /></div>}
                </div>
            }
        >
            {text}
        </Hover>
    );
}

// Small marker next to the Customer ID: hover to see every value cleaned in that row,
// including columns this table does not show (age, credit score, requested amount...)
function RowCleaned({ notes }) {
    const list = Object.entries(notes);
    if (!list.length) return null;
    return (
        <Hover
            width={460}
            label={`${list.length} value(s) cleaned in this row`}
            className="mt-1 flex w-fit items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-sky-700"
            tip={
                <>
                    <CleanedTitle>{list.length} value{list.length === 1 ? "" : "s"} cleaned in this row</CleanedTitle>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                        {list.slice(0, 6).map(([col, note]) => <CleanedNote key={col} note={note} label={COLUMN_LABELS[col] || col} />)}
                        {list.length > 6 && <p className="col-span-2 text-slate-400">and {list.length - 6} more: {list.slice(6).map(([col]) => COLUMN_LABELS[col] || col).join(", ")}</p>}
                    </div>
                </>
            }
        >
            {list.length} cleaned
        </Hover>
    );
}

// "N values cleaned" for the whole file: hover to see what was done and how often
function PreprocessingChip({ parsed }) {
    const notes = Object.values(parsed?.notes || {});
    const fixes = parsed?.headerFixes || [];
    if (!notes.length && !fixes.length) return null;
    const byReason = {};
    notes.forEach((n) => { byReason[n.why] = (byReason[n.why] || 0) + 1; });
    const reasons = Object.entries(byReason).sort((a, b) => b[1] - a[1]);
    return (
        <Hover
            width={340}
            className="inline-flex items-center gap-1.5 text-xs rounded-full bg-sky-50 text-sky-700 px-3 py-1"
            tip={
                <>
                    <CleanedTitle>Preprocessing done on this file</CleanedTitle>
                    <ul className="space-y-1 text-slate-300">
                        {reasons.slice(0, 10).map(([why, count]) => (
                            <li key={why} className="flex justify-between gap-3"><span>{why}</span><b className="text-white tabular-nums">{count}</b></li>
                        ))}
                        {reasons.length > 10 && <li>and {reasons.length - 10} other kinds of fix</li>}
                    </ul>
                    {fixes.length > 0 && (
                        <p className="mt-2 text-slate-300">Column names matched: {fixes.slice(0, 6).map((f) => `${f.from} → ${f.to}`).join(", ")}{fixes.length > 6 ? "…" : ""}</p>
                    )}
                </>
            }
        >
            {notes.length} value{notes.length === 1 ? "" : "s"} cleaned{fixes.length > 0 ? `, ${fixes.length} column name${fixes.length === 1 ? "" : "s"} matched` : ""}
        </Hover>
    );
}

// File name with a pencil. The extension stays fixed, so the renamed file still says what it is.
function FileName({ name, original, canRename, onRename }) {
    const [draft, setDraft] = useState(null); // null = not editing
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    const cleaned = (draft ?? "").replace(/[\\/:*?"<>|]/g, "").trim();

    const save = () => {
        if (!cleaned) return;
        onRename(cleaned + ext);
        setDraft(null);
    };

    if (canRename && draft !== null) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex min-w-0 items-center rounded-lg border border-blue-300 bg-white focus-within:ring-2 focus-within:ring-blue-200">
                    <input
                        autoFocus
                        aria-label="File name"
                        value={draft}
                        maxLength={120}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setDraft(null); }}
                        className="w-64 max-w-full rounded-lg bg-transparent px-3 py-1.5 text-sm font-semibold text-slate-900 outline-none"
                    />
                    <span className="pr-3 text-sm text-slate-400">{ext}</span>
                </div>
                <button type="button" onClick={save} disabled={!cleaned} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Save name</button>
                <button type="button" onClick={() => setDraft(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">Cancel</button>
            </div>
        );
    }

    return (
        <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
                <p className="font-semibold text-slate-900 truncate" title={name}>{name}</p>
                {canRename && (
                    <button type="button" onClick={() => setDraft(base)} className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50">
                        <Pencil size={12} /> Rename
                    </button>
                )}
            </div>
            {original !== name && <p className="text-xs text-slate-400 truncate">Original file: {original}</p>}
        </div>
    );
}

// One line of the green "what happened to each row" list
function ResultLine({ tone = "ok", rec, children }) {
    const Icon = tone === "ok" ? CheckCircle2 : tone === "none" ? MinusCircle : AlertTriangle;
    const color = tone === "ok" ? "text-emerald-600" : tone === "none" ? "text-slate-400" : "text-amber-600";
    return (
        <li className="flex items-start gap-2.5 py-1.5 text-sm">
            <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} />
            <span className="min-w-0 text-slate-700">
                <b className="text-slate-900">{rec.d.name || "No name"}</b>
                <span className="text-slate-500"> ({rec.d.customerId || `row ${rec.rowNo}`})</span>{" "}
                {children}
            </span>
        </li>
    );
}

const FieldChanges = ({ diffs }) => (
    <>
        {diffs.map((x, i) => (
            <span key={x.field}>
                {i > 0 && ", "}
                {x.label} <span className="text-slate-500">{x.oldValue === null || x.oldValue === "" ? "(blank)" : fmtValue(x.field, x.oldValue)}</span> → <b className="text-emerald-700">{fmtValue(x.field, x.newValue)}</b>
            </span>
        ))}
    </>
);

// ------------------------------------------------------------------ small pieces
function StatusBadge({ status }) {
    const m = STATUS_META[status] || STATUS_META.unchanged;
    return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${m.cls}`}>{m.label}</span>;
}

function SummaryCard({ icon: Icon, label, value, tone, hint }) {
    return (
        <div className={`group rounded-2xl border bg-white p-4 card-shadow transition-all hover:-translate-y-0.5 hover:shadow-lg`}>
            <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${tone}`}><Icon size={20} /></div>
            <div className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">{value}</div>
            <div className="text-sm font-medium text-slate-600">{label}</div>
            {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
        </div>
    );
}

// Previous -> New card for a changed customer, with the three actions
function ChangeDecisionCard({ rec, choice, onChoose }) {
    return (
        <div className={`rounded-2xl border bg-white p-4 transition-colors ${choice ? "border-slate-200" : "border-amber-300 bg-amber-50/40"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-amber-700 flex items-center gap-1.5">
                        <RefreshCw size={13} /> Existing Customer – Information Updated
                    </p>
                    <p className="mt-1 font-semibold text-slate-900">
                        {rec.display.name} <span className="font-normal text-slate-500">· {rec.customerId} · Row {rec.rowNo}</span>
                    </p>
                </div>
                {rec.matchedOn && rec.matchedOn !== "Customer ID" && (
                    <span className="text-xs rounded-full bg-orange-50 text-orange-700 border border-orange-200 px-2 py-0.5">Matched on {rec.matchedOn}</span>
                )}
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {rec.diffs.map((d) => (
                    <div key={d.field} className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-sm">
                        <p className="text-xs font-semibold text-slate-500 mb-1">{d.label}</p>
                        <p className="text-slate-500">Previous {d.label}: <span className="font-semibold text-rose-600 line-through decoration-rose-300">{fmtValue(d.field, d.oldValue)}</span></p>
                        <p className="text-slate-500">New {d.label}: <span className="font-semibold text-emerald-600">{fmtValue(d.field, d.newValue)}</span></p>
                    </div>
                ))}
            </div>

            <p className="mt-3 text-sm text-slate-600">
                This customer already exists in the database, but some information has changed. Do you want to update the existing customer record with the new information?
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
                {[
                    ["update", "Update Existing Record", "bg-blue-600 text-white border-blue-600", "text-blue-700 border-blue-200 hover:bg-blue-50"],
                    ["keep", "Keep Existing Information", "bg-slate-700 text-white border-slate-700", "text-slate-700 border-slate-300 hover:bg-slate-50"],
                    ["skip", "Skip This Record", "bg-slate-700 text-white border-slate-700", "text-slate-700 border-slate-300 hover:bg-slate-50"]
                ].map(([key, label, on, off]) => (
                    <button key={key} type="button" onClick={() => onChoose(key)}
                        className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors ${choice === key ? on : "bg-white " + off}`}>
                        {choice === key && <Check size={14} className="inline mr-1 -mt-0.5" />}{label}
                    </button>
                ))}
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ edit modal
const EDIT_FIELDS = [
    ["name", "Customer Name", "text"], ["phone", "Phone Number", "text"], ["email", "Email", "email"],
    ["monthly_income", "Salary (monthly)", "number"], ["employment_type", "Occupation", "text"], ["city", "Location", "text"],
    ["age", "Age", "number"], ["credit_score", "Credit Score", "number"], ["product_interest", "Product Interest", "text"],
    ["requested_amount", "Requested Amount", "number"], ["preferred_time", "Preferred Time", "text"], ["interest", "Interest", "text"],
    ["has_credit_card", "Has Credit Card", "yesno"], ["has_fixed_deposit", "Has Fixed Deposit", "yesno"], ["has_loan", "Has Loan", "yesno"],
    ["occupation_type", "Occupation Type", "text"], ["annual_income", "Annual Income", "number"], ["tenure_years", "Tenure (years)", "number"],
    ["credit_bureau_score", "Credit Bureau Score", "number"], ["avg_balance", "Average Balance", "number"],
    ["fd_page_visits_30d", "FD Page Visits (30 days)", "number"], ["salary_account", "Salary Account", "yesno"],
    ["bureau_max_dpd_12m", "Bureau Max DPD (12 months)", "number"]
];
const REQUIRED_FLAGS = ["has_credit_card", "has_fixed_deposit", "has_loan"];

// Saved yes / no values are true / false; files have yes / no. The form uses yes / no for both.
const formValues = (initial) => {
    const out = { ...initial };
    EDIT_FIELDS.filter(([, , type]) => type === "yesno").forEach(([f]) => {
        const s = String(out[f] ?? "").trim().toLowerCase();
        out[f] = ["yes", "true"].includes(s) ? "yes" : ["no", "false"].includes(s) ? "no" : "";
    });
    return out;
};

// Same rules as cleanRow in backend/services/customerDiff.js, so a wrong value is marked while typing.
function validateEdit(v, needsId) {
    const e = {};
    const text = (f) => String(v[f] ?? "").trim();
    if (needsId && !text("customer_id")) e.customer_id = "Customer ID is missing";
    if (!text("name")) e.name = "Name is missing";
    else if (/\d/.test(text("name")) || !/\p{L}/u.test(text("name"))) e.name = "Name must have letters only, no numbers";
    const phoneError = phoneProblem(v.phone);
    if (phoneError) e.phone = phoneError;
    if (!text("email")) e.email = "Email is missing";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text("email"))) e.email = "Email address is not valid";
    [["city", "Location"], ["employment_type", "Occupation"], ["occupation_type", "Occupation Type"]].forEach(([f, label]) => {
        if (text(f) && !/\p{L}/u.test(text(f))) e[f] = `${label} must be text, not a number`;
    });
    REQUIRED_FLAGS.forEach((f) => { if (!text(f)) e[f] = "Choose yes or no"; });
    [["monthly_income", 0, 1e9], ["requested_amount", 0, 1e9], ["age", 0, 120], ["credit_score", 0, 900],
     ["annual_income", 0, 1e9], ["tenure_years", 0, 100], ["credit_bureau_score", 0, 900], ["avg_balance", 0, 1e9],
     ["fd_page_visits_30d", 0, 1e6], ["bureau_max_dpd_12m", 0, 1e6]].forEach(([f, lo, hi]) => {
        const s = String(v[f] ?? "").trim();
        if (s === "") return;
        const n = Number(s.replace(/[₹,\s]/g, ""));
        if (!Number.isFinite(n) || n < lo || n > hi) e[f] = `Must be a number between ${lo} and ${hi.toLocaleString("en-IN")}`;
    });
    return e;
}

function EditModal({ initial: given, title, busy, serverError, allowId, notice, problemFields = [], onSave, onCancel }) {
    const fieldList = allowId ? [["customer_id", "Customer ID", "text"], ...EDIT_FIELDS] : EDIT_FIELDS;
    const [initial] = useState(() => formValues(given));
    const [vals, setVals] = useState(initial);
    const errors = validateEdit(vals, allowId);
    const errorCount = Object.keys(errors).length;
    const modified = fieldList.filter(([f]) => String(vals[f] ?? "") !== String(initial[f] ?? ""));
    return (
        <div className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onCancel}>
            <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl cb-pop" onClick={(e) => e.stopPropagation()}>
                <div className="px-6 py-4 border-b flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900">Edit customer</h3>
                        <p className="text-sm text-slate-500">{title}</p>
                    </div>
                    <button onClick={onCancel} className="text-slate-400 hover:text-slate-700" aria-label="Close"><X size={20} /></button>
                </div>
                {notice && (
                    <p className="mx-6 mt-4 flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {notice}
                    </p>
                )}
                <div className="p-6 overflow-y-auto grid gap-4 sm:grid-cols-2">
                    {fieldList.map(([f, label, type]) => {
                        const isMod = String(vals[f] ?? "") !== String(initial[f] ?? "");
                        const err = errors[f];
                        const clashes = !isMod && problemFields.includes(f);
                        return (
                            <label key={f} className="block text-sm">
                                <span className="font-medium text-slate-700 flex items-center gap-2">
                                    {label}
                                    {isMod && <span className="text-[10px] font-bold uppercase rounded bg-amber-100 text-amber-700 px-1.5 py-0.5">modified</span>}
                                    {clashes && <span className="text-[11px] font-semibold rounded bg-orange-100 text-orange-700 px-1.5 py-0.5">in conflict</span>}
                                </span>
                                {(() => {
                                    const shared = {
                                        value: vals[f] ?? "",
                                        "aria-invalid": Boolean(err),
                                        onChange: (e) => setVals((s) => ({ ...s, [f]: e.target.value })),
                                        className: `mt-1 w-full rounded-lg border px-3 py-2 outline-none transition-shadow focus:ring-2 ${
                                            err ? "border-rose-400 bg-rose-50 focus:ring-rose-200" : isMod ? "border-amber-300 bg-amber-50/50 focus:ring-amber-200" : clashes ? "border-orange-400 bg-orange-50/50 focus:ring-orange-200" : "border-slate-300 focus:ring-blue-200"}`
                                    };
                                    return type === "yesno"
                                        ? <select {...shared}><option value="">Not given</option><option value="yes">Yes</option><option value="no">No</option></select>
                                        : <input {...shared} type={type === "number" ? "text" : type} inputMode={type === "number" ? "decimal" : undefined} />;
                                })()}
                                {err && <span className="mt-1 block text-xs font-medium text-rose-700">Invalid: {err}</span>}
                            </label>
                        );
                    })}
                </div>
                {serverError && <p className="mx-6 mb-3 rounded-lg bg-rose-50 text-rose-700 text-sm p-3">{serverError}</p>}
                <div className="px-6 py-4 border-t flex items-center justify-between gap-3">
                    <span className={`text-xs ${errorCount ? "font-medium text-rose-700" : "text-slate-500"}`}>{errorCount ? `Fix ${errorCount} invalid value(s) to save` : modified.length ? `${modified.length} field(s) modified` : "No changes yet"}</span>
                    <div className="flex gap-2">
                        <button onClick={onCancel} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                        <button
                            disabled={busy || !modified.length || errorCount > 0}
                            onClick={() => onSave(vals, modified.map(([f]) => f))}
                            className="brand-gradient rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-50"
                        >
                            {busy ? "Saving…" : "Save"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ main component
export default function CustomerUploadCenter({ onRefresh }) {
    // phase: idle | validating | detecting | review | committing | done | failed
    const [phase, setPhase] = useState("idle");
    const [failedAt, setFailedAt] = useState(null);
    const [file, setFile] = useState(null);
    const [parsed, setParsed] = useState(null);           // { rows, notes, warnings, headerFixes, unknownCols }
    const [problem, setProblem] = useState(null);         // { issues, foundCols }
    const [apiProblem, setApiProblem] = useState("");
    const [analysis, setAnalysis] = useState(null);       // { counts, records }
    const [decisions, setDecisions] = useState({});
    const [summary, setSummary] = useState(null);
    const [stored, setStored] = useState({});             // customerId -> stored values after saving
    const [history, setHistory] = useState({});           // customerId -> [CustomerChange]
    const [drag, setDrag] = useState(false);
    const [uploads, setUploads] = useState([]);
    const [reanalysing, setReanalysing] = useState(false);
    const [resolved, setResolved] = useState({});         // rowNo -> true when an edit fixed a conflict / repeat / invalid row
    const [excluded, setExcluded] = useState({});         // rowNo -> true when the manager chose to leave a problem row out
    const [scoreShown, setScoreShown] = useState(false);  // visual "Customer Score" step only

    // table state
    const [q, setQ] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [sort, setSort] = useState({ key: "rowNo", dir: "asc" });
    const [page, setPage] = useState(0);
    const [editing, setEditing] = useState(null);         // { rec, initial }
    const [editBusy, setEditBusy] = useState(false);
    const [editErr, setEditErr] = useState("");
    const [toast, setToast] = useState(null);             // { text, warn }
    const [viewBatch, setViewBatch] = useState(null);     // upload id whose data is open in the viewer
    const inputRef = useRef(null);
    const resultRef = useRef(null);

    const loadUploads = useCallback(async () => {
        try {
            const res = await API.get("/upload-batches");
            setUploads(Array.isArray(res.data) ? res.data : []); // API already returns newest first
        } catch { /* history is optional */ }
    }, []);
    useEffect(() => { loadUploads(); }, [loadUploads]);
    useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.warn ? 7000 : 3500); return () => clearTimeout(t); }, [toast]);

    // Bring the green result into view as soon as the upload is saved
    useEffect(() => { if (phase === "done") resultRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [phase]);

    // --- stepper state is derived from the REAL phase
    const stepStates = useMemo(() => {
        const s = STEPS.map(() => "pending");
        const doneUpTo = { idle: -1, validating: 0, detecting: 1, review: 2, committing: scoreShown ? 4 : 3, done: 5, failed: -1 }[phase];
        for (let i = 0; i <= doneUpTo; i++) s[i] = "done";
        const active = { validating: 1, detecting: 2, review: 3, committing: scoreShown ? 5 : 4 }[phase];
        if (active !== undefined) s[active] = "active";
        if (phase === "failed" && failedAt !== null) {
            for (let i = 0; i < failedAt; i++) s[i] = "done";
            s[failedAt] = "failed";
        }
        return s;
    }, [phase, failedAt, scoreShown]);

    function reset() {
        setPhase("idle"); setFailedAt(null); setFile(null); setParsed(null); setProblem(null); setApiProblem("");
        setAnalysis(null); setDecisions({}); setSummary(null); setStored({}); setHistory({}); setResolved({}); setExcluded({}); setScoreShown(false);
        setQ(""); setStatusFilter("all"); setPage(0);
        if (inputRef.current) inputRef.current.value = "";
    }

    async function analyse(rows) {
        const res = await API.post("/customer-upload/analyze", { rows });
        return res.data;
    }

    async function handleFile(f) {
        if (!f || phase === "validating" || phase === "detecting" || phase === "committing") return;
        reset();
        setFile({ name: f.name, original: f.name, size: f.size });
        setPhase("validating");

        const result = await parseUploadFile(f);
        if (!result.ok) {
            setProblem({ issues: result.issues, foundCols: result.foundCols });
            setFailedAt(1); setPhase("failed");
            return;
        }
        setParsed(result);

        setPhase("detecting");
        try {
            const data = await analyse(result.rows);
            setAnalysis(data);
            setPhase("review");
        } catch (e) {
            setApiProblem(apiError(e, "Could not compare the file with existing customers."));
            setFailedAt(2); setPhase("failed");
        }
    }

    const onDrop = (e) => { e.preventDefault(); setDrag(false); handleFile(e.dataTransfer.files?.[0]); };

    // --- derived review data
    const records = analysis?.records || [];
    const changed = records.filter((r) => r.status === "changed");
    const undecided = changed.filter((r) => !decisions[r.rowNo]);
    const choose = (rowNo, v) => setDecisions((d) => ({ ...d, [rowNo]: v }));
    const chooseAll = (v) => setDecisions(Object.fromEntries(changed.map((r) => [r.rowNo, v])));

    // --- commit
    async function commit() {
        setPhase("committing");
        setApiProblem("");
        setScoreShown(false);
        const scoreTimer = setTimeout(() => setScoreShown(true), SCORE_STEP_MS);
        try {
            const res = await API.post("/customer-upload/commit", { rows: parsed.rows, fileName: file.name, decisions });
            const data = res.data;
            setSummary(data);

            // Make the browser copy match the database (the rest of the app reads it).
            try { await flushSync(); await refreshFromDatabase(["crm_customers", "crm_upload_batches", "crm_allocation_log"]); } catch (e) { console.error(e); }
            if (onRefresh) onRefresh();

            const ids = [...new Set(data.outcomes.filter((o) => ["added", "updated", "unchanged", "kept"].includes(o.outcome)).map((o) => o.customerId).filter(Boolean))];
            if (ids.length) {
                const [c, h] = await Promise.all([
                    API.get("/customer-upload/customers", { params: { ids: ids.join(",") } }),
                    API.get("/customer-upload/changes", { params: { ids: ids.join(",") } })
                ]);
                setStored(Object.fromEntries(c.data.customers.map((x) => [x.customerId, x])));
                setHistory(h.data.changes || {});
            }
            setPhase("done");
            loadUploads();
        } catch (e) {
            setApiProblem(apiError(e, "The upload could not be saved."));
            setFailedAt(5); setPhase("failed");
        } finally {
            clearTimeout(scoreTimer);
        }
    }

    // --- table rows (one list for both before and after saving)
    const outcomeByRow = useMemo(() => Object.fromEntries((summary?.outcomes || []).map((o) => [o.rowNo, o])), [summary]);

    const notesByRow = useMemo(() => {
        const map = {};
        Object.entries(parsed?.notes || {}).forEach(([key, note]) => {
            const [index, col] = key.split("|");
            (map[Number(index) + 2] ||= {})[col] = note;
        });
        return map;
    }, [parsed]);

    const tableRows = useMemo(() => records.map((r) => {
        const out = outcomeByRow[r.rowNo];
        const live = out && stored[r.customerId];
        const status = out ? out.outcome : r.status;
        // after saving, show what is really stored; before saving, show the file's values with pending changes
        const d = live
            ? { customerId: r.customerId, name: live.name, phone: live.phone, email: live.email, salary: live.salary, occupation: live.occupation, location: live.location, propensity: live.propensity }
            : r.display;
        const pending = !out && r.status === "changed"
            ? r.diffs.map((x) => ({ ...x, pending: true }))
            : [];
        return {
            ...r, status, fileStatus: r.status, d, pending, hist: history[r.customerId] || [], reason: out?.reason || r.reasons?.join(". "),
            notes: notesByRow[r.rowNo] || {},
            errors: live ? null : r.fieldErrors,
            resolved: !out && !!resolved[r.rowNo]
        };
    }), [records, outcomeByRow, stored, history, notesByRow, resolved]);

    // Rows shown in the "Ready" list (before saving) and in the green result list (after saving)
    const readyRows = tableRows.filter((r) => r.status === "new" || (r.status === "changed" && decisions[r.rowNo]));
    // A repeat with the same Customer ID and the same values loses no data, so it does not count as left out.
    const isExactRepeat = (r) => r.fileStatus === "duplicate" && r.conflictFields?.includes("customer_id");
    const leftOut = tableRows.filter((r) => ["skipped", "failed"].includes(r.status) && !isExactRepeat(r));
    // Rows that are still wrong. "Complete Upload" stays disabled until each one is fixed or left out.
    const isProblem = (r) => PROBLEM_STATUSES.includes(r.status) && !isExactRepeat(r);
    const problemRows = tableRows.filter((r) => isProblem(r) && !excluded[r.rowNo]);
    const excludedCount = tableRows.filter((r) => isProblem(r) && excluded[r.rowNo]).length;
    const resultRows = summary ? [...tableRows.filter((r) => !leftOut.includes(r)), ...leftOut] : [];

    const visible = useMemo(() => {
        const needle = q.trim().toLowerCase();
        let list = tableRows.filter((r) =>
            (statusFilter === "all" || r.status === statusFilter) &&
            (!needle || [r.d.customerId, r.d.name, r.d.phone, r.d.email, r.d.occupation, r.d.location].some((x) => String(x ?? "").toLowerCase().includes(needle))));
        const get = (r) => (sort.key === "rowNo" || sort.key === "status" ? r[sort.key] : r.d[sort.key]);
        list = list.slice().sort((a, b) => {
            const x = get(a), y = get(b);
            const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true });
            return sort.dir === "asc" ? cmp : -cmp;
        });
        return list;
    }, [tableRows, q, statusFilter, sort]);

    const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const safePage = Math.min(page, pages - 1);
    const pageRows = visible.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
    const toggleSort = (key) => { setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" })); setPage(0); };

    // --- editing
    function openEdit(r) {
        setEditErr("");
        const live = stored[r.customerId]?.fields;
        const fromFile = parsed?.rows?.[r.rowNo - 2] || {};
        const base = live || fromFile;
        setEditing({ rec: r, allowId: !live, initial: Object.fromEntries([...(live ? [] : [["customer_id"]]), ...EDIT_FIELDS].map(([f]) => [f, base[f] ?? ""])) });
    }

    async function saveEdit(vals, modifiedFields) {
        const r = editing.rec;
        setEditBusy(true); setEditErr("");
        try {
            if (phase === "done" && stored[r.customerId]) {
                // saved customer -> database, via the backend, with history
                const values = Object.fromEntries(modifiedFields.map((f) => [f, vals[f]]));
                await API.patch(`/customer-upload/customers/${encodeURIComponent(r.customerId)}`, { values });
                try { await refreshFromDatabase(["crm_customers"]); } catch (e) { console.error(e); }
                if (onRefresh) onRefresh();
                const [c, h] = await Promise.all([
                    API.get("/customer-upload/customers", { params: { ids: r.customerId } }),
                    API.get("/customer-upload/changes", { params: { ids: r.customerId } })
                ]);
                setStored((s) => ({ ...s, ...Object.fromEntries(c.data.customers.map((x) => [x.customerId, x])) }));
                setHistory((s) => ({ ...s, ...h.data.changes }));
                setToast({ text: "Customer saved. Change history updated." });
            } else {
                // not saved yet -> fix the value in the file and compare again
                setReanalysing(true);
                const index = r.rowNo - 2;
                const edits = Object.fromEntries(modifiedFields.map((f) => [f, vals[f]]));
                const cleaned = preprocessRow({ ...parsed.rows[index], ...edits }); // typed values get the same cleaning
                const rows = parsed.rows.slice();
                rows[index] = cleaned.row;
                const notes = { ...parsed.notes };
                modifiedFields.forEach((f) => {
                    delete notes[`${index}|${f}`];
                    if (cleaned.notes[f]) notes[`${index}|${f}`] = cleaned.notes[f];
                });

                const data = await analyse(rows);
                setParsed((p) => ({ ...p, rows, notes }));
                setAnalysis(data);
                setDecisions((d) => Object.fromEntries(Object.entries(d).filter(([k]) => data.records.find((x) => String(x.rowNo) === k)?.status === "changed")));

                // Rows that had a problem before this edit and do not have one now are resolved
                const before = Object.fromEntries(records.map((x) => [x.rowNo, x.status]));
                const nextResolved = {};
                data.records.forEach((x) => {
                    if (PROBLEM_STATUSES.includes(x.status)) return;
                    if (resolved[x.rowNo] || PROBLEM_STATUSES.includes(before[x.rowNo])) nextResolved[x.rowNo] = true;
                });
                setResolved(nextResolved);
                setExcluded((old) => ({ ...old, [r.rowNo]: false })); // an edited row is checked again

                const now = data.records.find((x) => x.rowNo === r.rowNo);
                if (now && PROBLEM_STATUSES.includes(now.status)) {
                    setToast({ warn: true, text: `Your change is kept, but this row still has a problem: ${now.reasons.join(". ")}` });
                } else {
                    setToast({ text: PROBLEM_STATUSES.includes(r.status) ? `Resolved. ${RESOLVED_TEXT[now?.status] || ""}.` : "Row updated and compared again." });
                }
            }
            setEditing(null);
        } catch (e) {
            setEditErr(apiError(e, "Could not save the changes."));
        } finally {
            setEditBusy(false); setReanalysing(false);
        }
    }

    async function downloadTemplate() {
        const Papa = (await import("papaparse")).default;
        const blob = new Blob([Papa.unparse({ fields: EXPECTED_COLS, data: [] })], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "customer_upload_template.csv";
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
    }

    const counts = analysis?.counts;
    const showTable = (phase === "review" || phase === "committing" || phase === "done") && records.length > 0;
    const busy = phase === "validating" || phase === "detecting" || phase === "committing";

    // ================================================================== render
    return (
        <div className="space-y-6">
            {/* HEADER + STEPPER */}
            <div className="rounded-2xl bg-white card-shadow overflow-hidden">
                <div className="px-6 pt-6 flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-900">Customer Data Upload</h2>
                        <p className="mt-1 text-sm text-slate-500 max-w-2xl">
                            Upload a customer dataset. Every record is compared with the customers already in the database, and you review all changes before anything is saved.
                        </p>
                    </div>
                    <button onClick={downloadTemplate} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                        <Download size={16} /> Template
                    </button>
                </div>
                <div className="px-4 sm:px-8 py-6 overflow-x-auto"><Stepper states={stepStates} /></div>
            </div>

            {/* DROPZONE / FILE CARD */}
            {(phase === "idle" || phase === "failed" || !file) ? (
                <div
                    onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                    onDragLeave={() => setDrag(false)}
                    onDrop={onDrop}
                    className={`rounded-2xl border-2 border-dashed p-10 text-center transition-all ${drag ? "border-blue-500 bg-blue-50 scale-[1.01]" : "border-slate-300 bg-white hover:border-blue-400"}`}
                >
                    <div className="mx-auto h-14 w-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center"><UploadCloud size={28} /></div>
                    <p className="mt-4 text-lg font-semibold text-slate-900">Drag &amp; drop your customer file here</p>
                    <p className="mt-1 text-sm text-slate-500">CSV or Excel (.csv, .xlsx, .xls) · also JSON, TSV, TXT · up to 15 MB</p>
                    <button type="button" onClick={() => inputRef.current?.click()} className="brand-gradient mt-5 rounded-lg px-5 py-2.5 text-sm font-semibold">
                        Browse Files
                    </button>
                    <p className="mt-4 text-xs text-slate-400">Required columns: {REQUIRED_COLS.join(", ")} · Recommended: customer_id</p>
                </div>
            ) : null}
            <input ref={inputRef} type="file" className="hidden"
                accept=".csv,.tsv,.txt,.json,.xlsx,.xls,.xlsm,.xlsb,.ods,.db,.sqlite,.sqlite3"
                onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ""; }} />

            {file && (
                <div className="rounded-2xl bg-white card-shadow p-4 flex flex-wrap items-center gap-4">
                    <div className="h-12 w-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><FileSpreadsheet size={24} /></div>
                    <div className="min-w-0 flex-1">
                        <FileName
                            name={file.name}
                            original={file.original}
                            canRename={phase === "review"}
                            onRename={(name) => setFile((f) => ({ ...f, name }))}
                        />
                        <p className="text-sm text-slate-500">
                            {formatBytes(file.size)}
                            {parsed && <> · <b className="text-slate-700">{parsed.rows.length.toLocaleString("en-IN")}</b> records detected</>}
                        </p>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                        phase === "failed" ? "bg-rose-50 text-rose-700"
                        : phase === "done" ? "bg-emerald-50 text-emerald-700"
                        : phase === "review" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700"}`}>
                        {busy && <Loader2 size={13} className="animate-spin" />}
                        {{ validating: "Validating file…", detecting: "Comparing with database…", review: "Awaiting review", committing: "Saving…", done: "Upload completed", failed: "Failed" }[phase]}
                    </span>
                    {!busy && (
                        <button onClick={reset} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50">
                            {phase === "done" ? "Upload another file" : "Remove"}
                        </button>
                    )}
                </div>
            )}

            {/* VALIDATION / API ERRORS */}
            {problem && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
                    <p className="flex items-center gap-2 font-semibold text-rose-700"><XCircle size={18} /> This file cannot be uploaded</p>
                    <ul className="mt-2 list-disc ml-6 text-sm text-rose-700 space-y-1">{problem.issues.map((t, i) => <li key={i}>{t}</li>)}</ul>
                    {problem.foundCols && (
                        <div className="mt-4">
                            <p className="text-sm font-semibold text-slate-700 mb-1.5">Columns found in your file</p>
                            <div className="flex flex-wrap gap-2">
                                {problem.foundCols.map((c) => (
                                    <span key={c} className={`text-xs px-2 py-1 rounded-full ${canonicalOf(c) ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>{c}</span>
                                ))}
                            </div>
                            <p className="mt-2 text-xs text-slate-500">Green = recognised · red = not recognised. Required: {REQUIRED_COLS.join(", ")}.</p>
                        </div>
                    )}
                </div>
            )}
            {apiProblem && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 flex items-start gap-2">
                    <ShieldAlert size={18} className="mt-0.5 shrink-0" /> <span>{apiProblem}</span>
                </div>
            )}
            {parsed?.warnings?.length > 0 && phase !== "failed" && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 flex items-start gap-2">
                    <AlertTriangle size={18} className="mt-0.5 shrink-0" /> <span>{parsed.warnings.join(" ")}</span>
                </div>
            )}

            {/* REVIEW SUMMARY CHIPS */}
            {(phase === "review" || phase === "committing") && counts && (
                <div className="rounded-2xl bg-white card-shadow p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900">Comparison result</h3>
                            <p className="text-sm text-slate-500">{counts.total.toLocaleString("en-IN")} records compared with the database. Nothing has been saved yet.</p>
                        </div>
                        <PreprocessingChip parsed={parsed} />
                    </div>
                    <div className="mt-4 grid grid-cols-2 md:grid-cols-6 gap-3">
                        {[["new", "New customers", "text-emerald-700 bg-emerald-50"], ["unchanged", "No changes", "text-slate-700 bg-slate-100"],
                          ["changed", "Information changed", "text-amber-700 bg-amber-50"], ["conflict", "Conflicts", "text-orange-700 bg-orange-50"],
                          ["duplicate", "Repeated in file", "text-slate-600 bg-slate-100"], ["failed", "Invalid rows", "text-rose-700 bg-rose-50"]].map(([k, label, tone]) => (
                            <button key={k} onClick={() => { setStatusFilter(statusFilter === k ? "all" : k); setPage(0); }}
                                className={`rounded-xl p-3 text-left transition-all hover:-translate-y-0.5 ${tone} ${statusFilter === k ? "ring-2 ring-blue-500" : ""}`}>
                                <div className="text-2xl font-bold tabular-nums">{counts[k]}</div>
                                <div className="text-xs font-medium">{label}</div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* DECISIONS */}
            {(phase === "review" || phase === "committing") && changed.length > 0 && (
                <div className="rounded-2xl bg-white card-shadow p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900">Review changes <span className="text-amber-600">({changed.length})</span></h3>
                            <p className="text-sm text-slate-500">These customers already exist, but the file has different information. Choose what to do with each one.</p>
                        </div>
                        <div className="flex flex-wrap gap-2 text-sm">
                            <span className="self-center text-slate-500">Apply to all:</span>
                            <button onClick={() => chooseAll("update")} className="rounded-lg border border-blue-200 text-blue-700 px-3 py-1.5 font-medium hover:bg-blue-50">Update all</button>
                            <button onClick={() => chooseAll("keep")} className="rounded-lg border border-slate-300 text-slate-700 px-3 py-1.5 font-medium hover:bg-slate-50">Keep all existing</button>
                            <button onClick={() => chooseAll("skip")} className="rounded-lg border border-slate-300 text-slate-700 px-3 py-1.5 font-medium hover:bg-slate-50">Skip all</button>
                        </div>
                    </div>
                    <div className="mt-4 space-y-3 max-h-[28rem] overflow-y-auto pr-1">
                        {changed.map((r) => <ChangeDecisionCard key={r.rowNo} rec={r} choice={decisions[r.rowNo]} onChoose={(v) => choose(r.rowNo, v)} />)}
                    </div>
                </div>
            )}

            {/* TABLE */}
            {showTable && (
                <div className="rounded-2xl bg-white card-shadow overflow-hidden">
                    <div className="p-5 flex flex-wrap items-center gap-3 border-b border-slate-100">
                        <div className="mr-auto">
                            <h3 className="text-lg font-bold text-slate-900">Customer records</h3>
                            <p className="text-xs text-slate-500">
                                {phase === "done" ? "Saved values. Hover a highlighted value to see its change history." : "Preview of the file. Highlighted values will change if you update."}
                                {Object.keys(parsed?.notes || {}).length > 0 && " Hover a dotted value to see how it was cleaned."}
                            </p>
                        </div>
                        <div className="relative">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search ID, name, phone, email…"
                                className="w-64 max-w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200" />
                        </div>
                        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}
                            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white outline-none">
                            <option value="all">All statuses</option>
                            {[...new Set(tableRows.map((r) => r.status))].map((s) => <option key={s} value={s}>{STATUS_META[s]?.label || s}</option>)}
                        </select>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm min-w-[1100px]">
                            <thead className="bg-slate-50 text-slate-500 text-left">
                                <tr>
                                    {[["customerId", "Customer ID"], ["name", "Customer Name"], ["phone", "Phone"], ["email", "Email"], ["salary", "Salary"],
                                      ["employment", "Occupation", "occupation"], ["location", "Location"], ["propensity", "Propensity"], ["status", "Record Status"]].map(([key, label, k2]) => {
                                        const sk = k2 || key;
                                        return (
                                            <th key={key} className="px-3 py-3 font-semibold whitespace-nowrap">
                                                <button onClick={() => toggleSort(sk)} className="inline-flex items-center gap-1 hover:text-slate-900">
                                                    {label}
                                                    {sort.key === sk ? (sort.dir === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />) : <ChevronDown size={14} className="opacity-20" />}
                                                </button>
                                            </th>
                                        );
                                    })}
                                    <th className="px-3 py-3 font-semibold text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pageRows.length === 0 && (
                                    <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400">No records match your search or filter.</td></tr>
                                )}
                                {pageRows.map((r) => {
                                    const hist = r.hist.filter((h) => h.source);
                                    const canEdit = phase === "review" || (phase === "done" && !!stored[r.customerId]);
                                    return (
                                        <tr key={r.rowNo} className={`border-t border-slate-100 transition-colors hover:bg-slate-50/80 ${r.resolved ? "bg-emerald-50/60" : r.status === "failed" ? "bg-rose-50/40" : ""}`}>
                                            <td className="px-3 py-3 font-mono text-xs text-slate-700">{r.d.customerId || "—"}<RowCleaned notes={r.notes} /></td>
                                            <td className="px-3 py-3 font-medium text-slate-900"><Cell value={r.d.name} field="name" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3 whitespace-nowrap"><Cell value={r.d.phone} field="phone" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3"><Cell value={r.d.email} field="email" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3 whitespace-nowrap"><Cell value={r.d.salary} field="monthly_income" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3"><Cell value={r.d.occupation} field="employment_type" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3"><Cell value={r.d.location} field="city" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3 tabular-nums"><Cell value={r.d.propensity === "" ? "" : `${r.d.propensity}`} field="propensity_score_demo" history={hist} pending={r.pending} notes={r.notes} errors={r.errors} /></td>
                                            <td className="px-3 py-3">
                                                <div title={r.reason || ""} className="flex flex-wrap items-center gap-1.5">
                                                    {r.resolved && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                                                            <Check size={12} strokeWidth={3} /> Resolved
                                                        </span>
                                                    )}
                                                    <StatusBadge status={r.status} />
                                                    {!summary && excluded[r.rowNo] && isProblem(r) && <span className="text-xs font-medium text-slate-600">Left out</span>}
                                                </div>
                                                {r.resolved && <p className="mt-1 text-[11px] text-emerald-700 max-w-[220px] leading-snug">{RESOLVED_TEXT[r.status]}</p>}
                                                {r.reason && ["failed", "conflict", "duplicate", "skipped"].includes(r.status) && (
                                                    <p className={`mt-1 text-[11px] max-w-[220px] leading-snug ${r.status === "failed" ? "text-rose-700" : "text-slate-500"}`}>{r.reason}</p>
                                                )}
                                            </td>
                                            <td className="px-3 py-3 text-right">
                                                {canEdit ? (
                                                    <button onClick={() => openEdit(r)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700">
                                                        <Pencil size={12} /> Edit
                                                    </button>
                                                ) : <span className="text-slate-300">—</span>}
                                                {phase === "review" && isProblem(r) && (
                                                    <button onClick={() => setExcluded((old) => ({ ...old, [r.rowNo]: !old[r.rowNo] }))} className="mt-1.5 block ml-auto whitespace-nowrap text-xs font-medium text-blue-700 hover:underline">
                                                        {excluded[r.rowNo] ? "Include again" : "Leave out"}
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
                        <span>
                            {visible.length === 0 ? "0 records" : `${safePage * PAGE_SIZE + 1}–${Math.min((safePage + 1) * PAGE_SIZE, visible.length)} of ${visible.length}`}
                            {reanalysing && <span className="ml-3 text-blue-600"><Loader2 size={13} className="inline animate-spin" /> comparing again…</span>}
                        </span>
                        <div className="flex items-center gap-1">
                            <button disabled={safePage === 0} onClick={() => setPage(safePage - 1)} className="rounded-lg border border-slate-300 p-1.5 disabled:opacity-40 hover:bg-slate-50"><ChevronLeft size={16} /></button>
                            <span className="px-3">Page {safePage + 1} / {pages}</span>
                            <button disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)} className="rounded-lg border border-slate-300 p-1.5 disabled:opacity-40 hover:bg-slate-50"><ChevronRight size={16} /></button>
                        </div>
                    </div>
                </div>
            )}

            {/* COMPLETE BAR: what will happen to each row, then the button */}
            {(phase === "review" || phase === "committing") && counts && (
                <div className="rounded-2xl bg-white card-shadow border border-slate-200 p-4">
                    {(problemRows.length > 0 || (undecided.length === 0 && readyRows.length > 0)) && (
                        <ul className="mb-3 max-h-72 overflow-y-auto border-b border-slate-100 pb-2" aria-label="What will happen to each row">
                            {problemRows.slice(0, MAX_LISTED).map((r) => (
                                <ResultLine key={r.rowNo} rec={r} tone="warn">
                                    <span className="text-rose-700">{r.status === "failed" ? "is invalid" : "has a problem"}: {r.reason}</span>
                                </ResultLine>
                            ))}
                            {undecided.length === 0 && readyRows.slice(0, MAX_LISTED).map((r) => {
                                const choice = decisions[r.rowNo];
                                if (r.status === "new") return <ResultLine key={r.rowNo} rec={r}>will be added as a new customer</ResultLine>;
                                if (choice === "update") return <ResultLine key={r.rowNo} rec={r}>will be updated: <FieldChanges diffs={r.diffs} /></ResultLine>;
                                return <ResultLine key={r.rowNo} rec={r} tone="none">{choice === "keep" ? "keeps its existing information" : "will be skipped"}</ResultLine>;
                            })}
                            {undecided.length === 0 && readyRows.length > MAX_LISTED && <li className="py-1.5 text-sm text-slate-500">and {readyRows.length - MAX_LISTED} more rows, listed in the table above</li>}
                        </ul>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-slate-600">
                            {problemRows.length > 0 && (
                                <span className="block font-medium text-rose-700">
                                    {problemRows.length} row(s) have wrong values. Press Edit in the table to fix them, or leave them out.{" "}
                                    {phase === "review" && (
                                        <button type="button" onClick={() => setExcluded((old) => ({ ...old, ...Object.fromEntries(problemRows.map((r) => [r.rowNo, true])) }))} className="text-blue-700 hover:underline">
                                            Leave out all {problemRows.length}
                                        </button>
                                    )}
                                </span>
                            )}
                            {undecided.length > 0
                                ? <><b className="text-amber-700">{undecided.length}</b> changed customer(s) still need a decision.</>
                                : <>Ready: <b>{counts.new}</b> new will be added{changed.length ? <>, <b>{changed.filter((r) => decisions[r.rowNo] === "update").length}</b> will be updated</> : null}.</>}
                            {excludedCount > 0 && <span> {excludedCount} row(s) will be left out.</span>}
                        </p>
                        <button onClick={commit} disabled={phase === "committing" || reanalysing || problemRows.length > 0 || undecided.length > 0 || (counts.new === 0 && changed.length === 0)}
                            className="brand-gradient inline-flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed">
                            {phase === "committing" ? <><Loader2 size={16} className="animate-spin" /> Saving…</> : <>Complete Upload <ArrowRight size={16} /></>}
                        </button>
                    </div>
                </div>
            )}

            {/* GREEN RESULT: what was really saved, row by row (from the server's answer) */}
            {phase === "done" && summary && (
                <div ref={resultRef} role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                    <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"><Check size={24} strokeWidth={3} /></span>
                        <div>
                            <h3 className="text-lg font-bold text-emerald-800">
                                {leftOut.length === 0
                                    ? "The dataset is fully uploaded"
                                    : `Upload saved, ${leftOut.length} of ${summary.totalRecords} rows left out`}
                            </h3>
                            <p className="text-sm text-emerald-700">
                                {file?.name}: {summary.newCustomers} added, {summary.updatedRecords} updated, {summary.unchangedRecords} unchanged
                            </p>
                        </div>
                    </div>
                    <ul className="mt-4 max-h-72 overflow-y-auto rounded-xl border border-emerald-100 bg-white px-4 py-2 divide-y divide-slate-100">
                        {resultRows.slice(0, MAX_LISTED).map((r) => {
                            if (r.status === "added") return <ResultLine key={r.rowNo} rec={r}>was added</ResultLine>;
                            if (r.status === "updated") return <ResultLine key={r.rowNo} rec={r}>was updated: <FieldChanges diffs={r.diffs} /></ResultLine>;
                            if (r.status === "kept") return <ResultLine key={r.rowNo} rec={r}>kept its existing information</ResultLine>;
                            if (r.status === "unchanged") return <ResultLine key={r.rowNo} rec={r}>was already up to date</ResultLine>;
                            if (isExactRepeat(r)) return <ResultLine key={r.rowNo} rec={r} tone="none">is a repeated row, so it was saved only once</ResultLine>;
                            return <ResultLine key={r.rowNo} rec={r} tone="warn">was not saved. {r.reason}</ResultLine>;
                        })}
                        {resultRows.length > MAX_LISTED && <li className="py-1.5 text-sm text-slate-500">and {resultRows.length - MAX_LISTED} more rows, listed in the table above</li>}
                    </ul>
                </div>
            )}

            {/* FINAL SUMMARY */}
            {phase === "done" && summary && (
                <div className="rounded-2xl bg-white card-shadow p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-xl font-bold text-slate-900 flex items-center gap-2">Upload summary</h3>
                            <p className="text-sm text-slate-500 mt-1">
                                Upload ID <code className="bg-slate-100 px-2 py-0.5 rounded">{summary.uploadId}</code>
                                <button onClick={() => navigator.clipboard?.writeText(summary.uploadId)} className="ml-2 text-blue-600 hover:underline inline-flex items-center gap-1"><Copy size={12} /> Copy</button>
                            </p>
                        </div>
                    </div>
                    <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-4">
                        <SummaryCard icon={Layers} label="Total Records Uploaded" value={summary.totalRecords} tone="bg-slate-100 text-slate-700" />
                        <SummaryCard icon={UserPlus} label="New Customers Added" value={summary.newCustomers} tone="bg-emerald-50 text-emerald-600" />
                        <SummaryCard icon={Users} label="Existing Customers Identified" value={summary.existingIdentified} tone="bg-blue-50 text-blue-600" />
                        <SummaryCard icon={RefreshCw} label="Updated Customer Records" value={summary.updatedRecords} tone="bg-indigo-50 text-indigo-600" />
                        <SummaryCard icon={Equal} label="Unchanged Records" value={summary.unchangedRecords} tone="bg-slate-100 text-slate-600" hint="Includes “keep existing”" />
                        <SummaryCard icon={SkipForward} label="Skipped Records" value={summary.skippedRecords} tone="bg-amber-50 text-amber-600" hint="Skipped, repeated or conflicting" />
                        <SummaryCard icon={XCircle} label="Failed Records" value={summary.failedRecords} tone="bg-rose-50 text-rose-600" hint="Invalid data" />
                        <SummaryCard icon={UserCheck} label="Changes Logged" value={Object.values(history).flat().filter((h) => h.uploadId === summary.uploadId).length} tone="bg-violet-50 text-violet-600" hint="Field-level history entries" />
                    </div>
                </div>
            )}

            {/* UPLOAD HISTORY */}
            <div className="rounded-2xl bg-white card-shadow p-5">
                <h3 className="text-lg font-bold text-slate-900 mb-3">Upload History</h3>
                {uploads.length === 0 ? <p className="text-sm text-slate-500">No uploads yet.</p> : (
                    <div className="overflow-auto max-h-72 border border-slate-100 rounded-xl">
                        <table className="w-full text-sm whitespace-nowrap">
                            <thead className="bg-slate-50 text-left text-slate-500 sticky top-0">
                                <tr>{["Upload ID", "Date & time", "File", "Rows", "Added", "Updated", "Skipped", "Action"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
                            </thead>
                            <tbody>
                                {uploads.map((b) => (
                                    <tr key={b.id} className="border-t border-slate-100">
                                        <td className="px-3 py-2"><code className="text-xs">{b.id}</code></td>
                                        <td className="px-3 py-2">{batchDate(b)}</td>
                                        <td className="px-3 py-2">{b.fileName || "—"}</td>
                                        <td className="px-3 py-2">{b.totalRows}</td>
                                        <td className="px-3 py-2">{b.addedCount}</td>
                                        <td className="px-3 py-2">{b.updatedCount}</td>
                                        <td className="px-3 py-2">{b.skippedCount}</td>
                                        <td className="px-3 py-2">
                                            <button
                                                onClick={() => setViewBatch(b.id)}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition-colors"
                                            >
                                                <Eye size={13} /> View
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

                {viewBatch && (
    <UploadBatchViewer
        batchId={viewBatch}
        onClose={() => setViewBatch(null)}
        EditModal={EditModal}
        onSaved={async () => {
            await refreshFromDatabase(["crm_customers"]);
            if (onRefresh) onRefresh();
        }}
    />
)}
            {editing && (
                <EditModal
                    initial={editing.initial}
                    title={`${editing.rec.d.name} · ${editing.rec.customerId || `Row ${editing.rec.rowNo}`}`}
                    busy={editBusy}
                    serverError={editErr}
                    allowId={editing.allowId}
                    notice={PROBLEM_STATUSES.includes(editing.rec.status) ? editing.rec.reason : ""}
                    problemFields={editing.rec.conflictFields}
                    onSave={saveEdit}
                    onCancel={() => !editBusy && setEditing(null)}
                />
            )}

            {toast && (
                <div className="fixed top-20 right-6 z-[95] rounded-xl bg-slate-900 text-white px-4 py-3 text-sm shadow-2xl cb-pop flex items-start gap-2 max-w-md">
                    {toast.warn
                        ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-400" />
                        : <Check size={16} className="mt-0.5 shrink-0 text-emerald-400" />} {toast.text}
                </div>
            )}
        </div>
    );
}