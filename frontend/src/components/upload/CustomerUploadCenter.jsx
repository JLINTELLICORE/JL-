import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
    UploadCloud, FileSpreadsheet, Check, X, AlertTriangle, XCircle, Users, UserPlus, UserCheck,
    RefreshCw, Equal, SkipForward, Pencil, Search, ChevronUp, ChevronDown, ChevronLeft, ChevronRight,
    ArrowRight, Download, Info, Loader2, ShieldAlert, Copy, History, Layers, Eye
} from "lucide-react";
import API from "../../api";
import { flushSync, refreshFromDatabase } from "../../dataSync";
import UploadBatchViewer from "./UploadBatchViewer";
import { parseUploadFile, formatBytes, canonicalOf, EXPECTED_COLS, REQUIRED_COLS } from "./parseUpload";

// ------------------------------------------------------------------ helpers
const STEPS = ["File Selected", "File Validation", "Duplicate Detection", "Review Changes", "Upload Completed"];
const PAGE_SIZE = 10;

const STATUS_META = {
    new:       { label: "New",         cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    unchanged: { label: "Unchanged",   cls: "bg-slate-100 text-slate-600 border-slate-200" },
    changed:   { label: "Changed",     cls: "bg-amber-50 text-amber-700 border-amber-200" },
    conflict:  { label: "Conflict",    cls: "bg-orange-50 text-orange-700 border-orange-200" },
    duplicate: { label: "Duplicate",   cls: "bg-slate-100 text-slate-500 border-slate-200" },
    failed:    { label: "Failed",      cls: "bg-rose-50 text-rose-700 border-rose-200" },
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

const fmtMoney = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? v : `₹${Number(v).toLocaleString("en-IN")}`);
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
        <ol className="flex items-start w-full" aria-label="Upload progress">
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

// ------------------------------------------------------------------ hover popover (real history)
function ChangeTip({ anchor, entries }) {
    if (!anchor) return null;
    const r = anchor.getBoundingClientRect();
    const width = 288;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    const above = r.top > 190;
    const style = { left, width, ...(above ? { bottom: window.innerHeight - r.top + 8 } : { top: r.bottom + 8 }) };
    return createPortal(
        <div style={style} className="fixed z-[90] rounded-xl bg-slate-900 text-white shadow-2xl p-3 text-xs cb-pop pointer-events-none">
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
        </div>,
        document.body
    );
}

function Cell({ value, field, history, pending }) {
    const [anchor, setAnchor] = useState(null);
    const ref = useRef(null);
    const entries = [...(pending || []), ...(history || [])].filter((h) => h.field === field);
    const changed = entries.length > 0;
    const text = fmtValue(field, value);
    if (!changed) return <span className={text === "—" ? "text-slate-300" : ""}>{text}</span>;
    return (
        <span
            ref={ref}
            onMouseEnter={() => setAnchor(ref.current)}
            onMouseLeave={() => setAnchor(null)}
            className={`cursor-help rounded-md px-1.5 py-0.5 border-b-2 border-dashed transition-colors ${
                pending?.some((p) => p.field === field)
                    ? "bg-amber-100 border-amber-400 text-amber-900"
                    : "bg-blue-50 border-blue-400 text-blue-900"}`}
        >
            {text}
            <ChangeTip anchor={anchor} entries={entries} />
        </span>
    );
}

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
    ["requested_amount", "Requested Amount", "number"], ["preferred_time", "Preferred Time", "text"], ["interest", "Interest", "text"]
];

function validateEdit(v) {
    const e = {};
    if (!String(v.name ?? "").trim()) e.name = "Name is required";
    const ph = String(v.phone ?? "").replace(/\D/g, "");
    if (!ph) e.phone = "Phone is required";
    else if (ph.length < 7 || ph.length > 15) e.phone = "Enter a valid phone number";
    if (String(v.email ?? "").trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email).trim())) e.email = "Enter a valid email";
    [["monthly_income", 0, 1e9], ["requested_amount", 0, 1e9], ["age", 0, 120], ["credit_score", 0, 900]].forEach(([f, lo, hi]) => {
        const s = String(v[f] ?? "").trim();
        if (s === "") return;
        const n = Number(s.replace(/[₹,\s]/g, ""));
        if (!Number.isFinite(n) || n < lo || n > hi) e[f] = `Must be a number between ${lo} and ${hi.toLocaleString("en-IN")}`;
    });
    return e;
}

function EditModal({ initial, title, busy, serverError, allowId, onSave, onCancel }) {
    const fieldList = allowId ? [["customer_id", "Customer ID", "text"], ...EDIT_FIELDS] : EDIT_FIELDS;
    const [vals, setVals] = useState(initial);
    const [touched, setTouched] = useState(false);
    const errors = validateEdit(vals);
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
                <div className="p-6 overflow-y-auto grid gap-4 sm:grid-cols-2">
                    {fieldList.map(([f, label, type]) => {
                        const isMod = String(vals[f] ?? "") !== String(initial[f] ?? "");
                        const err = touched && errors[f];
                        return (
                            <label key={f} className="block text-sm">
                                <span className="font-medium text-slate-700 flex items-center gap-2">
                                    {label}
                                    {isMod && <span className="text-[10px] font-bold uppercase rounded bg-amber-100 text-amber-700 px-1.5 py-0.5">modified</span>}
                                </span>
                                <input
                                    type={type === "number" ? "text" : type}
                                    inputMode={type === "number" ? "decimal" : undefined}
                                    value={vals[f] ?? ""}
                                    onChange={(e) => setVals((s) => ({ ...s, [f]: e.target.value }))}
                                    className={`mt-1 w-full rounded-lg border px-3 py-2 outline-none transition-shadow focus:ring-2 ${
                                        err ? "border-rose-400 focus:ring-rose-200" : isMod ? "border-amber-300 bg-amber-50/50 focus:ring-amber-200" : "border-slate-300 focus:ring-blue-200"}`}
                                />
                                {err && <span className="text-xs text-rose-600">{errors[f]}</span>}
                            </label>
                        );
                    })}
                </div>
                {serverError && <p className="mx-6 mb-3 rounded-lg bg-rose-50 text-rose-700 text-sm p-3">{serverError}</p>}
                <div className="px-6 py-4 border-t flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">{modified.length ? `${modified.length} field(s) modified` : "No changes yet"}</span>
                    <div className="flex gap-2">
                        <button onClick={onCancel} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                        <button
                            disabled={busy || !modified.length}
                            onClick={() => { setTouched(true); if (Object.keys(errors).length === 0) onSave(vals, modified.map(([f]) => f)); }}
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

    // table state
    const [q, setQ] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [sort, setSort] = useState({ key: "rowNo", dir: "asc" });
    const [page, setPage] = useState(0);
    const [editing, setEditing] = useState(null);         // { rec, initial }
    const [editBusy, setEditBusy] = useState(false);
    const [editErr, setEditErr] = useState("");
    const [toast, setToast] = useState("");
    const [viewBatch, setViewBatch] = useState(null);     // upload id whose data is open in the viewer
    const inputRef = useRef(null);

    const loadUploads = useCallback(async () => {
        try {
            const res = await API.get("/upload-batches");
            setUploads(Array.isArray(res.data) ? res.data : []); // API already returns newest first
        } catch { /* history is optional */ }
    }, []);
    useEffect(() => { loadUploads(); }, [loadUploads]);
    useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3500); return () => clearTimeout(t); }, [toast]);

    // --- stepper state is derived from the REAL phase
    const stepStates = useMemo(() => {
        const s = ["pending", "pending", "pending", "pending", "pending"];
        const doneUpTo = { idle: -1, validating: 0, detecting: 1, review: 2, committing: 3, done: 4, failed: -1 }[phase];
        for (let i = 0; i <= doneUpTo; i++) s[i] = "done";
        const active = { validating: 1, detecting: 2, review: 3, committing: 4 }[phase];
        if (active !== undefined) s[active] = "active";
        if (phase === "done") s[4] = "done";
        if (phase === "failed" && failedAt !== null) {
            for (let i = 0; i < failedAt; i++) s[i] = "done";
            s[failedAt] = "failed";
        }
        return s;
    }, [phase, failedAt]);

    function reset() {
        setPhase("idle"); setFailedAt(null); setFile(null); setParsed(null); setProblem(null); setApiProblem("");
        setAnalysis(null); setDecisions({}); setSummary(null); setStored({}); setHistory({});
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
        setFile({ name: f.name, size: f.size });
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
            setFailedAt(4); setPhase("failed");
        }
    }

    // --- table rows (one list for both before and after saving)
    const outcomeByRow = useMemo(() => Object.fromEntries((summary?.outcomes || []).map((o) => [o.rowNo, o])), [summary]);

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
        return { ...r, status, d, pending, hist: history[r.customerId] || [], reason: out?.reason || r.reasons?.[0] };
    }), [records, outcomeByRow, stored, history]);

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
                setToast("Customer saved. Change history updated.");
            } else {
                // not saved yet -> fix the value in the file and compare again
                setReanalysing(true);
                const rows = parsed.rows.slice();
                rows[r.rowNo - 2] = { ...rows[r.rowNo - 2], ...Object.fromEntries(modifiedFields.map((f) => [f, vals[f]])) };
                const data = await analyse(rows);
                setParsed((p) => ({ ...p, rows }));
                setAnalysis(data);
                setDecisions((d) => Object.fromEntries(Object.entries(d).filter(([k]) => data.records.find((x) => String(x.rowNo) === k)?.status === "changed")));
                setToast("Row updated and compared again.");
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
                <div className="px-4 sm:px-8 py-6"><Stepper states={stepStates} /></div>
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
                        <p className="font-semibold text-slate-900 truncate">{file.name}</p>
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
                        {(parsed?.headerFixes?.length > 0 || Object.keys(parsed?.notes || {}).length > 0) && (
                            <span className="inline-flex items-center gap-1.5 text-xs rounded-full bg-blue-50 text-blue-700 px-3 py-1">
                                <Info size={13} /> {parsed.headerFixes.length} column name(s) matched · {Object.keys(parsed.notes).length} value(s) tidied
                            </span>
                        )}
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
                                            <th key={key} className="px-4 py-3 font-semibold whitespace-nowrap">
                                                <button onClick={() => toggleSort(sk)} className="inline-flex items-center gap-1 hover:text-slate-900">
                                                    {label}
                                                    {sort.key === sk ? (sort.dir === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />) : <ChevronDown size={14} className="opacity-20" />}
                                                </button>
                                            </th>
                                        );
                                    })}
                                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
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
                                        <tr key={r.rowNo} className={`border-t border-slate-100 transition-colors hover:bg-slate-50/80 ${r.status === "failed" ? "bg-rose-50/40" : ""}`}>
                                            <td className="px-4 py-3 font-mono text-xs text-slate-700">{r.d.customerId || "—"}</td>
                                            <td className="px-4 py-3 font-medium text-slate-900"><Cell value={r.d.name} field="name" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3 whitespace-nowrap"><Cell value={r.d.phone} field="phone" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3"><Cell value={r.d.email} field="email" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3 whitespace-nowrap"><Cell value={r.d.salary} field="monthly_income" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3"><Cell value={r.d.occupation} field="employment_type" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3"><Cell value={r.d.location} field="city" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3 tabular-nums"><Cell value={r.d.propensity === "" ? "" : `${r.d.propensity}`} field="propensity_score_demo" history={hist} pending={r.pending} /></td>
                                            <td className="px-4 py-3">
                                                <div title={r.reason || ""}><StatusBadge status={r.status} /></div>
                                                {r.reason && ["failed", "conflict", "duplicate", "skipped"].includes(r.status) && (
                                                    <p className="mt-1 text-[11px] text-slate-500 max-w-[220px] leading-snug">{r.reason}</p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {canEdit ? (
                                                    <button onClick={() => openEdit(r)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700">
                                                        <Pencil size={12} /> Edit
                                                    </button>
                                                ) : <span className="text-slate-300">—</span>}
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

            {/* COMPLETE BAR */}
            {(phase === "review" || phase === "committing") && counts && (
                <div className="sticky bottom-3 z-20 rounded-2xl bg-white card-shadow border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-slate-600">
                        {undecided.length > 0
                            ? <><b className="text-amber-700">{undecided.length}</b> changed customer(s) still need a decision.</>
                            : <>Ready: <b>{counts.new}</b> new will be added{changed.length ? <>, <b>{changed.filter((r) => decisions[r.rowNo] === "update").length}</b> will be updated</> : null}.</>}
                    </p>
                    <button onClick={commit} disabled={phase === "committing" || undecided.length > 0 || (counts.new === 0 && changed.length === 0)}
                        className="brand-gradient inline-flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold disabled:opacity-50">
                        {phase === "committing" ? <><Loader2 size={16} className="animate-spin" /> Saving…</> : <>Complete Upload <ArrowRight size={16} /></>}
                    </button>
                </div>
            )}

            {/* FINAL SUMMARY */}
            {phase === "done" && summary && (
                <div className="rounded-2xl bg-white card-shadow p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-xl font-bold text-slate-900 flex items-center gap-2"><Check className="text-emerald-600" /> Upload completed</h3>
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
                    onSave={saveEdit}
                    onCancel={() => !editBusy && setEditing(null)}
                />
            )}

            {toast && (
                <div className="fixed bottom-6 right-6 z-[95] rounded-xl bg-slate-900 text-white px-4 py-3 text-sm shadow-2xl cb-pop flex items-center gap-2">
                    <Check size={16} className="text-emerald-400" /> {toast}
                </div>
            )}
        </div>
    );
}