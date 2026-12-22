import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Search, Loader2, AlertTriangle, ChevronLeft, ChevronRight, History, FileSpreadsheet, Info } from "lucide-react";
import API from "../../api";

// Colour code for every kind of row an upload can produce.
const OUTCOME = {
    added:     { label: "New – added",       row: "bg-emerald-50/70", bar: "border-l-emerald-500", badge: "bg-emerald-100 text-emerald-800 border-emerald-200", dot: "bg-emerald-500" },
    updated:   { label: "Updated",           row: "bg-blue-50/70",    bar: "border-l-blue-500",    badge: "bg-blue-100 text-blue-800 border-blue-200",         dot: "bg-blue-500" },
    unchanged: { label: "Unchanged",         row: "bg-white",         bar: "border-l-slate-300",   badge: "bg-slate-100 text-slate-600 border-slate-200",      dot: "bg-slate-400" },
    kept:      { label: "Kept existing",     row: "bg-violet-50/70",  bar: "border-l-violet-500",  badge: "bg-violet-100 text-violet-800 border-violet-200",   dot: "bg-violet-500" },
    skipped:   { label: "Duplicate / skipped", row: "bg-orange-50/80", bar: "border-l-orange-500", badge: "bg-orange-100 text-orange-800 border-orange-200",   dot: "bg-orange-500" },
    failed:    { label: "Failed",            row: "bg-rose-50/80",    bar: "border-l-rose-500",    badge: "bg-rose-100 text-rose-800 border-rose-200",         dot: "bg-rose-500" }
};
const ORDER = ["added", "updated", "unchanged", "kept", "skipped", "failed"];
const PAGE_SIZE = 10;

const MONEY = new Set(["monthly_income", "requested_amount"]);
const money = (v) => (v === "" || v == null || isNaN(Number(v)) ? v : String(Number(v)));   // plain number, as saved
const show = (field, v) => (v === null || v === undefined || v === "" ? "—" : MONEY.has(field) ? money(v) : String(v));
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

// ------------------------------------------------------------------ hover popover (portal, so the table never clips it)
function Hover({ content, className = "", children }) {
    const [anchor, setAnchor] = useState(null);
    const ref = useRef(null);
    let pop = null;
    if (anchor && content) {
        const r = anchor.getBoundingClientRect();
        const width = 288;
        const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
        const above = r.top > 200;
        const style = { left, width, ...(above ? { bottom: window.innerHeight - r.top + 8 } : { top: r.bottom + 8 }) };
        pop = createPortal(
            <div style={style} className="fixed z-[120] rounded-xl bg-slate-900 text-white shadow-2xl p-3 text-xs pointer-events-none">
                {content}
            </div>,
            document.body
        );
    }
    return (
        <span ref={ref} className={className} onMouseEnter={() => setAnchor(ref.current)} onMouseLeave={() => setAnchor(null)}>
            {children}{pop}
        </span>
    );
}

function DiffTip({ diff, applied, when, outcome }) {
    return (
        <>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-300 mb-2">
                <History size={12} /> {applied ? "Change history" : "Not applied"}
            </div>
            <p className="font-semibold text-sm">{diff.label}</p>
            <p className="mt-0.5 text-slate-300">
                {applied ? "Previous Value" : "In database"}: <span className="text-rose-300 font-medium">{show(diff.field, diff.oldValue)}</span>
            </p>
            <p className="text-slate-300">
                {applied ? "Updated Value" : "In your file"}: <span className="text-emerald-300 font-medium">{show(diff.field, diff.newValue)}</span>
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
                {applied ? `Updated On: ${fmtDate(when)}` : outcome === "kept" ? "Manager chose to keep the existing information" : "This value was not saved"}
            </p>
        </>
    );
}

function Cell({ row, field, value }) {
    // A value edited by hand after this upload: show the new value, with old/new on hover.
    const edit = row.edits?.[field];
    if (edit) {
        return (
            <Hover
                className="cursor-help rounded-md px-1.5 py-0.5 border-b-2 border-dashed font-medium bg-blue-100 border-blue-500 text-blue-900"
                content={<DiffTip diff={edit} applied when={edit.createdAt} />}
            >
                {show(field, edit.newValue)}
            </Hover>
        );
    }
    const diff = (row.diffs || []).find((d) => d.field === field);
    const text = show(field, value);
    if (!diff) return <span className={text === "—" ? "text-slate-300" : ""}>{text}</span>;
    const applied = row.outcome === "updated";
    const cls = applied
        ? "bg-blue-100 border-blue-500 text-blue-900"
        : row.outcome === "kept" ? "bg-violet-100 border-violet-500 text-violet-900" : "bg-orange-100 border-orange-500 text-orange-900";
    return (
        <Hover
            className={`cursor-help rounded-md px-1.5 py-0.5 border-b-2 border-dashed font-medium ${cls}`}
            content={<DiffTip diff={diff} applied={applied} when={row.when} outcome={row.outcome} />}
        >
            {text}
        </Hover>
    );
}

function StatusBadge({ row }) {
    const m = OUTCOME[row.outcome] || OUTCOME.unchanged;
    const notes = [];
    if (row.reason) notes.push(row.reason);
    if (row.outcome === "updated" && row.diffs?.length) notes.push(`Fields updated: ${row.diffs.map((d) => d.label).join(", ")}`);
    const badge = (
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${m.badge}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} /> {m.label}
        </span>
    );
    if (!notes.length) return badge;
    return (
        <Hover className="cursor-help" content={<div className="space-y-1.5">{notes.map((n, i) => <p key={i} className="text-slate-100">{n}</p>)}</div>}>
            {badge}
        </Hover>
    );
}

// ------------------------------------------------------------------ viewer
export default function UploadBatchViewer({ batchId, onClose, EditModal, onSaved }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [q, setQ] = useState("");
    const [filter, setFilter] = useState("all");
    const [page, setPage] = useState(0);
    const [editing, setEditing] = useState(null);   // { row, initial }
    const [busy, setBusy] = useState(false);
    const [editErr, setEditErr] = useState("");

    const getCustomer = async (id) =>
        (await API.get("/customer-upload/customers", { params: { ids: id } })).data.customers[0];

    async function openEdit(row) {
        setError(""); setEditErr("");
        try {
            const c = await getCustomer(row.customerId);
            if (!c) return setError("This customer is no longer in the database.");
            setEditing({ row, initial: c.fields });
        } catch (e) {
            setError(e?.response?.data?.message || "Could not load this customer.");
        }
    }

    async function saveEdit(vals, changed) {
        const id = editing.row.customerId;
        setBusy(true); setEditErr("");
        try {
            const values = Object.fromEntries(changed.map((f) => [f, vals[f]]));
            await API.patch(`/customer-upload/customers/${encodeURIComponent(id)}`, { values });
            const c = await getCustomer(id);
            setData((old) => ({
                ...old,
                rows: old.rows.map((r) => (r.customerId === id ? { ...r, d: { ...r.d, ...c } } : r))
            }));
            setEditing(null);
            await onSaved?.();
        } catch (e) {
            setEditErr(e?.response?.data?.message || "Could not save the changes.");
        } finally {
            setBusy(false);
        }
    }

    useEffect(() => {
        let alive = true;
        setLoading(true); setError(""); setData(null);
        API.get(`/customer-upload/batches/${encodeURIComponent(batchId)}`)
            .then((res) => { if (alive) setData(res.data); })
            .catch((e) => { if (alive) setError(e?.response?.data?.message || e?.message || "Could not load this upload."); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [batchId]);

    useEffect(() => {
        const onKey = (e) => e.key === "Escape" && !editing && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose, editing]);

    // Manual edits made since this upload, by customer and field (latest one wins).
    const [edits, setEdits] = useState({});

    useEffect(() => {
        let alive = true;
        const ids = [...new Set((data?.rows || []).map((r) => r.customerId).filter(Boolean))];
        const since = new Date(data?.batch?.createdAt || 0);

        async function load() {
            const found = {};
            for (let i = 0; i < ids.length; i += 100) {
                const res = await API.get("/customer-upload/changes", { params: { ids: ids.slice(i, i + 100).join(",") } });
                Object.entries(res.data.changes).forEach(([id, list]) => {
                    list.forEach((c) => {   // newest first
                        if (c.source !== "manual-edit" || new Date(c.createdAt) < since) return;
                        found[id] ||= {};
                        found[id][c.field] ||= c;
                    });
                });
            }
            if (alive) setEdits(found);
        }

        load().catch((e) => console.error("Could not load edit history:", e));
        return () => { alive = false; };
    }, [data]);

    const rows = useMemo(
        () => (data?.rows || []).map((r) => ({
            ...r,
            when: data.batch?.createdAt,
            // skipped / failed rows were never saved, so they get no edit highlight
            edits: ["skipped", "failed"].includes(r.outcome) ? undefined : edits[r.customerId]
        })),
        [data, edits]
    );
    const counts = useMemo(() => {
        const c = {};
        rows.forEach((r) => { c[r.outcome] = (c[r.outcome] || 0) + 1; });
        return c;
    }, [rows]);

    const visible = useMemo(() => {
        const t = q.trim().toLowerCase();
        return rows.filter((r) => {
            if (filter !== "all" && r.outcome !== filter) return false;
            if (!t) return true;
            const d = r.d || {};
            return [r.customerId, d.name, d.phone, d.email, d.occupation, d.location].some((v) => String(v ?? "").toLowerCase().includes(t));
        });
    }, [rows, q, filter]);

    const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const cur = Math.min(page, pages - 1);
    const slice = visible.slice(cur * PAGE_SIZE, cur * PAGE_SIZE + PAGE_SIZE);
    useEffect(() => setPage(0), [q, filter]);

    const b = data?.batch;
    return createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl bg-white shadow-2xl">
                {/* header */}
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                    <div className="min-w-0">
                        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                            <FileSpreadsheet size={20} className="text-blue-600" />
                            <span className="truncate">{b?.fileName || "Uploaded data"}</span>
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                            <code className="rounded bg-slate-100 px-1.5 py-0.5">{batchId}</code>
                            {b?.createdAt && <span className="ml-2">{fmtDateTime(b.createdAt)}</span>}
                        </p>
                    </div>
                    <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
                </div>

                {loading && (
                    <div className="flex items-center justify-center gap-2 p-16 text-slate-500"><Loader2 className="animate-spin" size={18} /> Loading uploaded data…</div>
                )}
                {error && !loading && (
                    <div className="m-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"><AlertTriangle size={16} className="mt-0.5" /> {error}</div>
                )}

                {data && !loading && (
                    <>
                        {/* colour legend = filters */}
                        <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
                            <button
                                onClick={() => setFilter("all")}
                                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${filter === "all" ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
                            >
                                All rows · {rows.length}
                            </button>
                            {ORDER.filter((k) => counts[k]).map((k) => (
                                <button
                                    key={k}
                                    onClick={() => setFilter(filter === k ? "all" : k)}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${OUTCOME[k].badge} ${filter === k ? "ring-2 ring-offset-1 ring-slate-400" : "opacity-90 hover:opacity-100"}`}
                                >
                                    <span className={`h-2 w-2 rounded-full ${OUTCOME[k].dot}`} /> {OUTCOME[k].label} · {counts[k]}
                                </button>
                            ))}
                        </div>

                        {!data.detailed && (
                            <p className="mx-5 mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                <Info size={14} className="mt-0.5 shrink-0" /> This upload was made before row-level results were saved, so only the customers it added or updated are listed.
                            </p>
                        )}
                        {data.detailed && !data.complete && (
                            <p className="mx-5 mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                <Info size={14} className="mt-0.5 shrink-0" /> Very large upload: only the first {rows.length} rows are shown.
                            </p>
                        )}

                        {/* search */}
                        <div className="px-5 pt-3">
                            <div className="relative max-w-sm">
                                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    value={q}
                                    onChange={(e) => setQ(e.target.value)}
                                    placeholder="Search name, ID, phone, email…"
                                    className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                                />
                            </div>
                        </div>

                        {/* table */}
                        <div className="mx-5 mt-3 overflow-auto rounded-xl border border-slate-100">
                            <table className="w-full whitespace-nowrap text-sm">
                                <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                                    <tr>
                                        {["Row", "Customer ID", "Name", "Phone", "Email", "Salary", "Occupation", "Location", "Propensity", "Status", "Action"].map((h) => (
                                            <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {slice.map((r, i) => {
                                        const m = OUTCOME[r.outcome] || OUTCOME.unchanged;
                                        const d = r.d || {};
                                        return (
                                            <tr key={`${r.rowNo}-${i}`} className={`border-t border-slate-100 border-l-4 transition-colors hover:brightness-95 ${m.row} ${m.bar}`}>
                                                <td className="px-3 py-2.5 text-slate-400 tabular-nums">{r.rowNo}</td>
                                                <td className="px-3 py-2.5"><code className="text-xs">{r.customerId || "—"}</code></td>
                                                <td className="px-3 py-2.5 font-medium text-slate-900"><Cell row={r} field="name" value={d.name} /></td>
                                                <td className="px-3 py-2.5"><Cell row={r} field="phone" value={d.phone} /></td>
                                                <td className="px-3 py-2.5"><Cell row={r} field="email" value={d.email} /></td>
                                                <td className="px-3 py-2.5"><Cell row={r} field="monthly_income" value={d.salary} /></td>
                                                <td className="px-3 py-2.5"><Cell row={r} field="employment_type" value={d.occupation} /></td>
                                                <td className="px-3 py-2.5"><Cell row={r} field="city" value={d.location} /></td>
                                                <td className="px-3 py-2.5 tabular-nums"><Cell row={r} field="propensity_score_demo" value={d.propensity === "" ? "" : `${d.propensity}`} /></td>
                                                <td className="px-3 py-2.5"><StatusBadge row={r} /></td>
                                                <td className="px-3 py-2.5">
                                                    {["added", "updated", "unchanged", "kept"].includes(r.outcome) && r.customerId ? (
                                                        <button onClick={() => openEdit(r)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700">
                                                            Edit
                                                        </button>
                                                    ) : (
                                                        <span className="text-slate-300">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {slice.length === 0 && (
                                        <tr><td colSpan={11} className="px-3 py-10 text-center text-slate-400">No rows match.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* pagination */}
                        <div className="flex items-center justify-between px-5 py-4 text-xs text-slate-500">
                            <span>{visible.length === 0 ? "0 rows" : `${cur * PAGE_SIZE + 1}–${Math.min(visible.length, cur * PAGE_SIZE + PAGE_SIZE)} of ${visible.length}`}</span>
                            <div className="flex items-center gap-2">
                                <button disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 hover:bg-slate-50"><ChevronLeft size={14} /></button>
                                <span>Page {cur + 1} / {pages}</span>
                                <button disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 hover:bg-slate-50"><ChevronRight size={14} /></button>
                            </div>
                        </div>
                    </>
                )}
            </div>

            {editing && createPortal(
                <div className="relative z-[110]">
                    <EditModal
                        initial={editing.initial}
                        title={editing.row.customerId}
                        busy={busy}
                        serverError={editErr}
                        onSave={saveEdit}
                        onCancel={() => !busy && setEditing(null)}
                    />
                </div>,
                document.body
            )}
        </div>,
        document.body
    );
}