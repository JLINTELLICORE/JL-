import { useCallback, useEffect, useMemo, useState } from "react";
import API from "../api";
import { refreshFromDatabase } from "../dataSync";

const PRIORITY_STYLE = {
    HIGH: "bg-green-100 text-green-700",
    MEDIUM: "bg-yellow-100 text-yellow-700",
    LOW: "bg-slate-100 text-slate-600"
};

const errText = (e) => e?.response?.data?.message || e.message || "Something went wrong";

export default function AllocationManager({ onRefresh }) {
    const [overview, setOverview] = useState(null);
    const [bucket, setBucket] = useState("unallocated");
    const [priority, setPriority] = useState("");
    const [q, setQ] = useState("");
    const [list, setList] = useState({ total: 0, items: [] });
    const [selected, setSelected] = useState(new Set());
    const [tab, setTab] = useState("customers");
    const [history, setHistory] = useState({ total: 0, items: [] });

    const [thresholdInput, setThresholdInput] = useState("");
    const [thresholdReason, setThresholdReason] = useState("");
    const [target, setTarget] = useState("");
    const [reason, setReason] = useState("");
    const [lock, setLock] = useState(true);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null); // { type: "ok" | "error", text }
    const [preview, setPreview] = useState(null);

    const say = (type, text) => setMsg({ type, text });

    const loadOverview = useCallback(async () => {
        const { data } = await API.get("/allocation-manager/overview");
        setOverview(data);
        setThresholdInput((v) => (v === "" ? String(data.threshold) : v));
        setBucket((b) => b || "unallocated");
    }, []);

    const loadList = useCallback(async () => {
        const { data } = await API.get("/allocation-manager/customers", {
            params: { bucket, priority: priority || undefined, q: q || undefined, limit: 200 }
        });
        setList(data);
    }, [bucket, priority, q]);

    const loadHistory = useCallback(async () => {
        const { data } = await API.get("/allocation-manager/history", { params: { limit: 100 } });
        setHistory(data);
    }, []);

    const reloadAll = useCallback(async () => {
        try {
            await Promise.all([loadOverview(), loadList(), loadHistory()]);
        } catch (e) {
            say("error", errText(e));
        }
    }, [loadOverview, loadList, loadHistory]);

    useEffect(() => { reloadAll(); }, [reloadAll]);
    useEffect(() => { setSelected(new Set()); }, [bucket, priority, q]);

    // after any server-side change, also refresh the browser copy used by the rest of the app
    async function afterChange() {
        await refreshFromDatabase();
        if (onRefresh) onRefresh();
        await reloadAll();
        setSelected(new Set());
    }

    async function act(fn, okText) {
        setBusy(true);
        setMsg(null);
        try {
            const res = await fn();
            await afterChange();
            say("ok", typeof okText === "function" ? okText(res?.data) : okText);
        } catch (e) {
            const ids = e?.response?.data?.details?.ids;
            say("error", errText(e) + (ids?.length ? ` (${ids.length} customer(s): ${ids.slice(0, 5).join(", ")}${ids.length > 5 ? "…" : ""})` : ""));
        } finally {
            setBusy(false);
        }
    }

    const selectedIds = useMemo(() => [...selected], [selected]);
    const selectedItems = list.items.filter((c) => selected.has(c.id));
    const hasCallbackSelected = selectedItems.some((c) => c.isCallback);

    const toggle = (id) =>
        setSelected((s) => {
            const n = new Set(s);
            n.has(id) ? n.delete(id) : n.add(id);
            return n;
        });
    const selectable = list.items.filter((c) => !c.isCallback);
    const allSelected = selectable.length > 0 && selectable.every((c) => selected.has(c.id));

    const repName = (id) => overview?.reps.find((r) => r.id === id)?.name || id || "Unallocated";

    if (!overview) {
        return <div className="bg-white rounded-2xl p-6 card-shadow">{msg ? msg.text : "Loading allocation data…"}</div>;
    }

    return (
        <div className="space-y-6">
            {msg && (
                <div className={`rounded-xl p-4 text-sm ${msg.type === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
                    {msg.text}
                </div>
            )}

            {/* REP availability + counts */}
            <div className="grid gap-4 md:grid-cols-3">
                {overview.reps.map((r) => (
                    <button
                        key={r.id}
                        onClick={() => { setBucket(r.id); setTab("customers"); }}
                        className={`text-left bg-white rounded-2xl p-5 card-shadow border-2 ${bucket === r.id ? "border-indigo-400" : "border-transparent"}`}
                    >
                        <div className="flex justify-between items-center">
                            <p className="font-bold text-slate-900">{r.name}</p>
                            <span className={`px-2 py-1 rounded-full text-xs ${r.available ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                                {r.available ? "Available" : "On leave"}
                            </span>
                        </div>
                        <p className="text-3xl font-bold mt-2">{r.total}</p>
                        <p className="text-xs text-slate-500">
                            High {r.high} · Medium {r.medium} · Low {r.low}
                        </p>
                        <p className="text-xs text-slate-500">
                            🔒 {r.locked} locked · 📞 {r.callback} callback (protected)
                        </p>
                    </button>
                ))}
                <button
                    onClick={() => { setBucket("unallocated"); setTab("customers"); }}
                    className={`text-left bg-white rounded-2xl p-5 card-shadow border-2 ${bucket === "unallocated" ? "border-indigo-400" : "border-transparent"}`}
                >
                    <p className="font-bold text-slate-900">Unallocated pool</p>
                    <p className="text-3xl font-bold mt-2">{overview.unallocated.total}</p>
                    <p className="text-xs text-slate-500">
                        High {overview.unallocated.high} · Medium {overview.unallocated.medium} · Low {overview.unallocated.low}
                    </p>
                </button>
            </div>

            {/* Threshold + run controls */}
            <div className="bg-white rounded-2xl p-6 card-shadow space-y-4">
                <h3 className="text-lg font-bold text-slate-900">Allocation settings</h3>
                <div className="flex flex-wrap gap-3 items-end">
                    <label className="text-sm">
                        Customers per available REP
                        <input
                            type="number" min="1" max="500"
                            value={thresholdInput}
                            onChange={(e) => setThresholdInput(e.target.value)}
                            className="border rounded-lg p-2 block w-32"
                        />
                    </label>
                    <label className="text-sm flex-1 min-w-48">
                        Reason (optional)
                        <input value={thresholdReason} onChange={(e) => setThresholdReason(e.target.value)} className="border rounded-lg p-2 block w-full" />
                    </label>
                    <button
                        disabled={busy}
                        onClick={() => act(
                            () => API.put("/allocation-manager/threshold", { threshold: Number(thresholdInput), reason: thresholdReason }),
                            "Threshold saved. It is used from the next allocation run."
                        )}
                        className="border px-4 py-2 rounded-lg"
                    >Save</button>
                    <button
                        disabled={busy}
                        onClick={() => act(
                            () => API.put("/allocation-manager/threshold", { threshold: Number(thresholdInput), reason: thresholdReason, applyNow: true }),
                            (d) => `Threshold saved and applied. ${d?.run?.moved ?? 0} customer(s) moved.`
                        )}
                        className="brand-gradient text-white px-4 py-2 rounded-lg"
                    >Save &amp; apply now</button>
                </div>

                <div className="flex flex-wrap gap-3 items-center">
                    <button
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true);
                            try { setPreview((await API.post("/allocation-manager/run", { dryRun: true })).data); }
                            catch (e) { say("error", errText(e)); }
                            finally { setBusy(false); }
                        }}
                        className="border px-4 py-2 rounded-lg"
                    >Preview automatic allocation</button>
                    <button
                        disabled={busy}
                        onClick={() => act(
                            () => API.post("/allocation-manager/run", { trigger: "manager-run" }),
                            (d) => `Allocation run complete. ${d?.moved ?? 0} customer(s) moved.`
                        )}
                        className="brand-gradient text-white px-4 py-2 rounded-lg"
                    >Run allocation now</button>
                    <span className="text-xs text-slate-500">
                        Runs automatically every hour and at midnight. Callback and locked customers are never moved by it.
                        {overview.lastRunAt && ` Last run: ${new Date(overview.lastRunAt).toLocaleString()}`}
                    </span>
                </div>

                {preview && (
                    <div className="bg-slate-50 rounded-xl p-4 text-sm">
                        <p className="font-semibold">
                            Preview: {preview.moved} customer(s) would move · available: {preview.availableReps.join(", ") || "none"}
                            {preview.onLeaveReps.length ? ` · on leave: ${preview.onLeaveReps.join(", ")}` : ""}
                        </p>
                        <p className="text-slate-500">
                            After the run: {Object.entries(preview.summary.perRep).map(([id, v]) => `${id} ${v.total}`).join(" · ")} · Unallocated {preview.summary.unallocated}
                        </p>
                        <button className="text-indigo-600 mt-1" onClick={() => setPreview(null)}>Dismiss</button>
                    </div>
                )}
            </div>

            {/* Tabs */}
            <div className="flex gap-2">
                {["customers", "history"].map((t) => (
                    <button
                        key={t}
                        onClick={() => { setTab(t); if (t === "history") loadHistory(); }}
                        className={`px-4 py-2 rounded-lg text-sm ${tab === t ? "brand-gradient text-white" : "bg-white border"}`}
                    >{t === "customers" ? "Customers" : "Allocation history"}</button>
                ))}
            </div>

            {tab === "customers" && (
                <div className="bg-white rounded-2xl p-6 card-shadow space-y-4">
                    <div className="flex flex-wrap gap-3 items-center">
                        <h3 className="text-lg font-bold text-slate-900">
                            {bucket === "unallocated" ? "Unallocated pool" : repName(bucket)} ({list.total})
                        </h3>
                        <select value={priority} onChange={(e) => setPriority(e.target.value)} className="border rounded-lg p-2 text-sm">
                            <option value="">All priorities</option>
                            <option value="HIGH">High</option>
                            <option value="MEDIUM">Medium</option>
                            <option value="LOW">Low</option>
                        </select>
                        <input placeholder="Search name / id" value={q} onChange={(e) => setQ(e.target.value)} className="border rounded-lg p-2 text-sm" />
                    </div>

                    {/* Bulk actions */}
                    <div className="bg-slate-50 rounded-xl p-4 space-y-3">
                        <p className="text-sm font-semibold">{selected.size} selected</p>
                        {hasCallbackSelected && (
                            <p className="text-sm text-red-600">Callback customers are protected and cannot be transferred. Unselect them.</p>
                        )}
                        <div className="flex flex-wrap gap-3 items-end">
                            <label className="text-sm">
                                Move to
                                <select value={target} onChange={(e) => setTarget(e.target.value)} className="border rounded-lg p-2 block">
                                    <option value="">Unallocated pool</option>
                                    {overview.reps.map((r) => (
                                        <option key={r.id} value={r.id} disabled={!r.available}>
                                            {r.name}{r.available ? "" : " (on leave)"}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="text-sm flex-1 min-w-48">
                                Reason (required)
                                <input value={reason} onChange={(e) => setReason(e.target.value)} className="border rounded-lg p-2 block w-full" />
                            </label>
                            <label className="text-sm flex items-center gap-2">
                                <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
                                Lock (protect from automatic allocation)
                            </label>
                        </div>
                        <div className="flex flex-wrap gap-3">
                            <button
                                disabled={busy || !selected.size || hasCallbackSelected || !reason.trim()}
                                onClick={() => act(
                                    () => API.post("/allocation-manager/transfer", { customerIds: selectedIds, toRepId: target || null, reason, lock }),
                                    (d) => `${d?.moved ?? 0} customer(s) moved${d?.locked ? " and locked" : ""}.`
                                )}
                                className="brand-gradient text-white px-4 py-2 rounded-lg disabled:opacity-40"
                            >Apply transfer</button>
                            <button
                                disabled={busy || !selected.size || !reason.trim()}
                                onClick={() => act(() => API.post("/allocation-manager/lock", { customerIds: selectedIds, locked: true, reason }), (d) => `${d?.updated ?? 0} locked.`)}
                                className="border px-4 py-2 rounded-lg disabled:opacity-40"
                            >Lock</button>
                            <button
                                disabled={busy || !selected.size || !reason.trim()}
                                onClick={() => act(() => API.post("/allocation-manager/lock", { customerIds: selectedIds, locked: false, reason }), (d) => `${d?.updated ?? 0} unlocked.`)}
                                className="border px-4 py-2 rounded-lg disabled:opacity-40"
                            >Unlock</button>
                        </div>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-slate-500 border-b">
                                    <th className="py-2 w-8">
                                        <input
                                            type="checkbox" checked={allSelected}
                                            onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((c) => c.id)))}
                                        />
                                    </th>
                                    <th>Customer</th><th>Score</th><th>Priority</th><th>Status</th><th>Flags</th>
                                </tr>
                            </thead>
                            <tbody>
                                {list.items.map((c) => (
                                    <tr key={c.id} className="border-b">
                                        <td className="py-2">
                                            <input type="checkbox" disabled={c.isCallback} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                                        </td>
                                        <td>{c.name} <span className="text-slate-400">({c.id})</span></td>
                                        <td>{c.score}</td>
                                        <td><span className={`px-2 py-1 rounded-full text-xs ${PRIORITY_STYLE[c.priority]}`}>{c.priority}</span></td>
                                        <td>{c.status}</td>
                                        <td>
                                            {c.isCallback && <span title="Open callback: owner can never be changed automatically" className="mr-2">📞 Callback</span>}
                                            {c.isLocked && <span title={c.lockReason || "Locked"}>🔒 Locked</span>}
                                        </td>
                                    </tr>
                                ))}
                                {!list.items.length && (
                                    <tr><td colSpan="6" className="py-6 text-center text-slate-500">No customers here.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === "history" && (
                <div className="bg-white rounded-2xl p-6 card-shadow">
                    <h3 className="text-lg font-bold text-slate-900 mb-3">Allocation history ({history.total})</h3>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-slate-500 border-b">
                                    <th className="py-2">When</th><th>Customer</th><th>From → To</th><th>Type</th><th>By</th><th>Reason</th>
                                </tr>
                            </thead>
                            <tbody>
                                {history.items.map((h) => (
                                    <tr key={h.id} className="border-b align-top">
                                        <td className="py-2 whitespace-nowrap">{new Date(h.at).toLocaleString()}</td>
                                        <td>{h.customerName || h.customerId}</td>
                                        <td>{h.fromName || h.from || "Unallocated"} → {h.toName || h.to || "Unallocated"}</td>
                                        <td>{h.isManual ? "Manual" : "Automatic"}{h.trigger ? ` · ${h.trigger}` : ""}</td>
                                        <td>{h.changedByName || h.changedById || "System"}</td>
                                        <td>{h.reason}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}