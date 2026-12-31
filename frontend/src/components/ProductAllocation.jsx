// frontend/src/components/ProductAllocation.jsx
// Manager page "Customers by Product".
//   * Two views: "Assigned to reps" (one column per rep) and "Not assigned" (opened by its button).
//   * Tick any number of customers, then press "Change representative". Only then does the
//     window open, offering ONLY representatives who handle each customer's product.
//   * A representative who already has 30 can still be chosen. The server then ranks their
//     customers and the chosen ones together by propensity and keeps the best 30. The window
//     shows who comes in and who goes back to "Not assigned" before anything is moved.
//
// The product rules come from the server (backend/config/productRoutes.js), which checks
// every move again (product, leave and the daily limit).

import { useEffect, useMemo, useState } from "react";
import API from "../api";
import { flushSync, refreshFromDatabase } from "../dataSync";
import {
    activeLoad,
    allowedRepIds,
    buildCallList,
    isCalledToday,
    limitFor,
    productsOfRep
} from "../dailyQuota";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SALES_REPS } from "../allocationEngine";
import { isCallbackOpen } from "../callbackEngine";

const PAGE = 40;

const productOf = c => String(c.product_interest || "").trim() || "No product";
const byPropensity = (a, b) => (Number(b.propensity) || 0) - (Number(a.propensity) || 0);
const plural = n => `${n} customer${n === 1 ? "" : "s"}`;

function readOpenCallbackIds() {
    try {
        const list = JSON.parse(localStorage.getItem("crm_followups") || "[]");
        return new Set(list.filter(isCallbackOpen).map(f => String(f.customerId)));
    } catch {
        return new Set();
    }
}

function groupBy(list, keyOf) {
    const groups = new Map();
    list.forEach(item => {
        const key = keyOf(item);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    });
    return [...groups].sort((a, b) => a[0].localeCompare(b[0]));
}

// Highlighted score: green = high (75+), amber = medium (50-74), red = low.
function PropensityBadge({ value }) {
    const score = Number(value) || 0;
    const colour =
        score >= 75 ? "bg-green-700 text-white"
            : score >= 50 ? "bg-amber-200 text-amber-800"
                : "bg-red-100 text-red-800";
    return (
        <span
            title={`Propensity score ${score}%`}
            className={`${colour} shrink-0 rounded-lg px-2.5 py-1 text-base font-bold tabular-nums`}
        >
            {score}%
        </span>
    );
}

function CustomerRow({ customer, checked, onTick, tag, showProduct = false }) {
    const details = [showProduct && productOf(customer), tag].filter(Boolean).join(" · ");
    return (
        <label
            className={`border rounded-xl p-3 flex items-center gap-3 cursor-pointer ${
                checked ? "border-blue-600 bg-blue-50" : "border-slate-200 hover:bg-slate-50"
            }`}
        >
            <input
                type="checkbox"
                checked={checked}
                onChange={() => onTick(customer)}
                aria-label={`Select ${customer.name}`}
                className="h-4 w-4 shrink-0 cursor-pointer"
            />
            <span className="min-w-0 flex-1">
                <span className="block font-semibold text-slate-900 break-words">{customer.name}</span>
                {details && <span className="block text-sm text-slate-500">{details}</span>}
            </span>
            <PropensityBadge value={customer.propensity} />
        </label>
    );
}

// Names with their score, used in the "best 30" explanation.
function ScoreList({ title, list }) {
    if (!list.length) return null;
    return (
        <div>
            <p className="font-semibold text-slate-900">{title} ({list.length})</p>
            <ul className="mt-1 max-h-28 overflow-y-auto">
                {list.map(c => (
                    <li key={c.id} className="flex justify-between gap-3 pr-2">
                        <span className="min-w-0 break-words">{c.name}</span>
                        <span className="tabular-nums font-medium">{c.score}%</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export default function ProductAllocation({ customers, limits, onRefresh }) {
    const [view, setView] = useState("assigned"); // "assigned" | "unassigned"
    const [search, setSearch] = useState("");
    const [product, setProduct] = useState("");
    const [page, setPage] = useState(0);
    const [selectedIds, setSelectedIds] = useState(() => new Set());

    const [open, setOpen] = useState(false);     // the "change representative" window
    const [targets, setTargets] = useState({});  // { group key: rep id }
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    // Answer of the server for the current choice: { key, byRep: { repId: result }, error }
    const [preview, setPreview] = useState({ key: "", byRep: {}, error: "" });

    // Keep the page in step with the database.
    useEffect(() => {
        const reload = async () => {
            try {
                await flushSync();
                await refreshFromDatabase();
            } catch (e) {
                console.error(e);
            }
        };
        reload();
        const timer = setInterval(reload, 30000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (!message) return undefined;
        const timer = setTimeout(() => setMessage(""), 6000);
        return () => clearTimeout(timer);
    }, [message]);

    // `customers` is replaced on every refresh, so this follows the stored follow-ups.
    const callbackIds = useMemo(() => (customers ? readOpenCallbackIds() : new Set()), [customers]);
    const isCallback = c => callbackIds.has(String(c.id));

    // ---------- representatives ----------
    const repInfo = id => limits?.reps?.find(r => r.id === id);
    const repName = id => repInfo(id)?.name || `Sales Representative ${Number(id.slice(1))}`;
    const loadOf = id => repInfo(id)?.active ?? activeLoad(customers, id);

    // ---------- lists ----------
    const needle = search.trim().toLowerCase();
    const matches = c =>
        (!product || productOf(c) === product) &&
        (!needle ||
            String(c.name || "").toLowerCase().includes(needle) ||
            String(c.id).toLowerCase().includes(needle));

    const products = [...new Set(customers.map(productOf))].sort((a, b) => a.localeCompare(b));
    const allUnassigned = customers.filter(c => !c.assignedTo);
    const unassigned = allUnassigned.filter(matches).sort(byPropensity);

    // Short note on customers the automatic allocation does not move.
    const tagOf = c =>
        isCallback(c) ? "Callback" : isCalledToday(c) ? "Called today" : c.isLocked ? "Fixed by manager" : "";

    // ---------- selection ----------
    const isTicked = c => selectedIds.has(String(c.id));
    const selected = customers.filter(isTicked);

    function setTicked(list, on) {
        setSelectedIds(prev => {
            const next = new Set(prev);
            list.forEach(c => (on ? next.add(String(c.id)) : next.delete(String(c.id))));
            return next;
        });
    }
    const tick = c => setTicked([c], !isTicked(c));

    // ---------- change representative ----------
    const callbacks = selected.filter(isCallback);
    const movable = selected.filter(c => !isCallback(c));

    // Customers that share the same allowed reps are decided together (all loans, all cards, ...).
    const groups = groupBy(movable, c => allowedRepIds(c.product_interest, SALES_REPS).join(",")).map(
        ([key, list]) => ({
            key,
            list,
            title: [...new Set(list.map(productOf))].join(", "),
            reps: key.split(",").filter(id => list.some(c => c.assignedTo !== id))
        })
    );

    const moversOf = (group, id) => group.list.filter(c => c.assignedTo !== id);

    // Places already taken on rep `id` by the choices made for the other groups.
    const usedByOthers = (id, key, chosen) =>
        groups
            .filter(g => g.key !== key && chosen[g.key] === id)
            .reduce((sum, g) => sum + moversOf(g, id).length, 0);

    // Why this group cannot go to this representative ("" = it can).
    function blockedReason(id) {
        const info = repInfo(id);
        if (!info) return "Login not created";
        if (!info.available) return "On leave";
        return "";
    }

    // false = the representative would go over the limit, so the best 30 are kept.
    const hasRoom = (group, id, chosen) =>
        loadOf(id) + usedByOthers(id, group.key, chosen) + moversOf(group, id).length <= limitFor(limits, id);

    function openWindow() {
        const chosen = {};
        groups.forEach(g => {
            const usable = g.reps.filter(id => !blockedReason(id));
            const pick = usable.find(id => hasRoom(g, id, chosen)) || usable[0];
            if (pick) chosen[g.key] = pick;
        });
        setTargets(chosen);
        setError("");
        setOpen(true);
    }

    function closeWindow() {
        if (!busy) setOpen(false);
    }

    // Only groups with a valid choice are moved; the rest stay ticked.
    const ready = groups.filter(g => targets[g.key] && !blockedReason(targets[g.key]));

    // One request per representative.
    const byRep = new Map();
    ready.forEach(g => {
        const id = targets[g.key];
        byRep.set(id, [...(byRep.get(id) || []), ...moversOf(g, id)]);
    });

    // Ask the server what this choice would do. The preview changes nothing.
    const choiceKey = open
        ? JSON.stringify([...byRep].map(([id, list]) => [id, list.map(c => String(c.id))]))
        : "";
    useEffect(() => {
        if (!choiceKey) return undefined;
        let alive = true;
        Promise.all(
            JSON.parse(choiceKey).map(async ([toRepId, customerIds]) => [
                toRepId,
                (await API.post("/allocation-manager/transfer-preview", { customerIds, toRepId })).data
            ])
        )
            .then(list => { if (alive) setPreview({ key: choiceKey, byRep: Object.fromEntries(list), error: "" }); })
            .catch(e => {
                if (alive) {
                    setPreview({
                        key: choiceKey,
                        byRep: {},
                        error: e?.response?.data?.message || "Could not check the daily limit. Close this window and try again."
                    });
                }
            });
        return () => { alive = false; };
    }, [choiceKey]);

    const checking = open && byRep.size > 0 && preview.key !== choiceKey;
    const results = preview.key === choiceKey ? Object.entries(preview.byRep) : [];
    const moveCount = results.reduce((sum, [, r]) => sum + r.added.length, 0);

    async function confirmMove() {
        if (!moveCount || busy || checking) return;
        setBusy(true);
        setError("");

        const done = [];
        let failed = "";
        try {
            await flushSync(); // finish pending browser -> database saves first
            for (const [id, list] of byRep) {
                const res = await API.post("/allocation-manager/transfer", {
                    customerIds: list.map(c => String(c.id)),
                    toRepId: id,
                    reason: "Changed by manager",
                    lock: true // otherwise the next automatic run would move them back
                });
                done.push([id, res.data]);
            }
        } catch (e) {
            failed = e?.response?.data?.message || e?.message || "Could not change the representative.";
        }

        if (done.length) {
            setTicked(done.flatMap(([, r]) => r.added), false);
            setMessage(
                done.map(([id, r]) =>
                    `${plural(r.added.length)} moved to ${repName(id)}` +
                    (r.released.length ? `, ${r.released.length} moved to Not assigned` : "") +
                    (r.notAdded.length ? `, ${r.notAdded.length} not moved (score too low)` : "")
                ).join(". ") + "."
            );
        }
        setError(failed);
        if (!failed) setOpen(false);

        try {
            await refreshFromDatabase();
            if (onRefresh) onRefresh();
        } catch (e) {
            console.error(e);
        }
        setBusy(false);
    }

    const viewButton = (id, label, count) => (
        <button
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={`px-4 py-2 rounded-lg font-medium border ${
                view === id
                    ? "bg-blue-700 border-blue-700 text-white"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
        >
            {label} ({count})
        </button>
    );

    const lastPage = Math.max(0, Math.ceil(unassigned.length / PAGE) - 1);
    const currentPage = Math.min(page, lastPage);
    const visible = unassigned.slice(currentPage * PAGE, (currentPage + 1) * PAGE);
    const fromNo = currentPage * PAGE + 1;
    const toNo = currentPage * PAGE + visible.length;
    const pagerButton =
        "border border-slate-300 rounded-lg p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed";
    const allTicked = list => list.length > 0 && list.every(isTicked);

    const selectAll = (list, label) => (
        <button
            type="button"
            onClick={() => setTicked(list, !allTicked(list))}
            aria-label={`${allTicked(list) ? "Clear" : "Select all"} ${label}`}
            className="text-sm font-medium text-blue-700 hover:underline shrink-0"
        >
            {allTicked(list) ? "Clear" : "Select all"}
        </button>
    );

    return (
        <div className="space-y-5">
            {/* VIEW BUTTONS, SEARCH, PRODUCT FILTER */}
            <div className="flex flex-wrap items-center gap-3">
                {viewButton("assigned", "Assigned to reps", customers.length - allUnassigned.length)}
                {viewButton("unassigned", "Not assigned", allUnassigned.length)}

                <div className="flex flex-wrap gap-3 w-full xl:w-auto xl:ml-auto">
                    <input
                        type="search"
                        value={search}
                        onChange={e => { setSearch(e.target.value); setPage(0); }}
                        placeholder="Search customer"
                        aria-label="Search customer by name or ID"
                        className="border border-slate-300 bg-white rounded-lg px-3 py-2 flex-1 min-w-40"
                    />
                    <select
                        value={product}
                        onChange={e => { setProduct(e.target.value); setPage(0); }}
                        aria-label="Filter by product"
                        className="border border-slate-300 bg-white rounded-lg px-3 py-2 flex-1 min-w-40"
                    >
                        <option value="">All products</option>
                        {products.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                </div>
            </div>

            {/* ASSIGNED: ONE COLUMN PER REPRESENTATIVE */}
            {view === "assigned" && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                    {SALES_REPS.map(id => {
                        // Everyone this rep still has to call, plus customers already called today.
                        const all = buildCallList(customers, id, Infinity).list;
                        const list = all.filter(matches);
                        const onLeave = repInfo(id)?.available === false;

                        return (
                            <section key={id} className="bg-white rounded-2xl p-4 card-shadow min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                    <h3 className="font-bold text-slate-900">{repName(id)}</h3>
                                    <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm shrink-0">
                                        {all.length}
                                    </span>
                                </div>
                                <p className="text-sm text-slate-600 mt-1">{productsOfRep(id).join(" + ")}</p>
                                {onLeave && (
                                    <p className="inline-block mt-2 bg-red-100 text-red-700 px-2 py-1 rounded-lg text-xs font-medium">
                                        On leave today
                                    </p>
                                )}

                                <div className="mt-4 space-y-4 max-h-[62vh] overflow-y-auto">
                                    {list.length === 0 && (
                                        <p className="text-sm text-slate-500">
                                            {all.length ? "No customers match your search." : "No customers."}
                                        </p>
                                    )}
                                    {groupBy(list, productOf).map(([name, items]) => (
                                        <div key={name} className="space-y-2">
                                            <div className="flex items-center justify-between gap-2 pr-1">
                                                <p className="text-sm font-semibold text-slate-700">
                                                    {name} ({items.length})
                                                </p>
                                                {selectAll(items, `${name} customers of ${repName(id)}`)}
                                            </div>
                                            {items.map(c => (
                                                <CustomerRow
                                                    key={c.id}
                                                    customer={c}
                                                    checked={isTicked(c)}
                                                    onTick={tick}
                                                    tag={tagOf(c)}
                                                />
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </section>
                        );
                    })}
                </div>
            )}

            {/* NOT ASSIGNED: SHOWN ONLY AFTER PRESSING ITS BUTTON */}
            {view === "unassigned" && (
                <section className="bg-white rounded-2xl p-4 card-shadow">
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <h3 className="font-bold text-slate-900">
                            Showing {fromNo}–{toNo} of {plural(unassigned.length)}, highest score first
                        </h3>
                        {visible.length > 0 && selectAll(visible, "customers shown")}
                    </div>
                    {unassigned.length === 0 && (
                        <p className="text-sm text-slate-500">
                            {allUnassigned.length ? "No customers match your search." : "Every customer is assigned."}
                        </p>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                        {visible.map(c => (
                            <CustomerRow
                                key={c.id}
                                customer={c}
                                checked={isTicked(c)}
                                onTick={tick}
                                tag={tagOf(c)}
                                showProduct
                            />
                        ))}
                    </div>
                    {unassigned.length > PAGE && (
                        <div className="mt-4 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                aria-label="Previous customers"
                                disabled={currentPage === 0}
                                onClick={() => setPage(currentPage - 1)}
                                className={pagerButton}
                            >
                                <ChevronLeft size={18} />
                            </button>
                            <span className="text-sm text-slate-600 tabular-nums whitespace-nowrap">
                                {fromNo}–{toNo} of {unassigned.length}
                            </span>
                            <button
                                type="button"
                                aria-label="Next customers"
                                disabled={currentPage >= lastPage}
                                onClick={() => setPage(currentPage + 1)}
                                className={pagerButton}
                            >
                                <ChevronRight size={18} />
                            </button>
                        </div>
                    )}
                </section>
            )}

            {/* SELECTION BAR: APPEARS AFTER THE FIRST TICK */}
            {selected.length > 0 && (
                <div className="sticky bottom-4 z-40 bg-white border border-blue-600 rounded-2xl shadow-xl p-4 flex flex-wrap items-center gap-3">
                    <p className="font-semibold text-slate-900 mr-auto" aria-live="polite">
                        {plural(selected.length)} selected
                    </p>
                    <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className="border px-4 py-2 rounded-lg"
                    >
                        Clear selection
                    </button>
                    <button
                        type="button"
                        onClick={openWindow}
                        className="brand-gradient text-white px-5 py-2 rounded-lg font-medium"
                    >
                        Change representative
                    </button>
                </div>
            )}

            {/* CHANGE REPRESENTATIVE WINDOW */}
            {open && selected.length > 0 && (
                <div
                    className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
                    onClick={closeWindow}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="move-title"
                        className="bg-white rounded-2xl p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl"
                        onClick={e => e.stopPropagation()}
                    >
                        <h3 id="move-title" className="text-lg font-bold text-slate-900 mb-4">
                            {selected.length === 1
                                ? "Move this customer to another representative?"
                                : `Move these ${selected.length} customers to another representative?`}
                        </h3>

                        <div className="space-y-5 mb-5">
                            {groups.map(g => (
                                <fieldset key={g.key} className="space-y-2">
                                    <legend className="font-semibold text-slate-900">
                                        {g.title} ({g.list.length})
                                    </legend>
                                    <p className="text-sm text-slate-600 max-h-20 overflow-y-auto">
                                        {g.list
                                            .map(c => `${c.name} (${c.assignedTo ? `now with ${repName(c.assignedTo)}` : "not assigned"})`)
                                            .join(", ")}
                                    </p>
                                    {g.reps.map(id => {
                                        const blocked = blockedReason(id);
                                        const full = !blocked && !hasRoom(g, id, targets);
                                        const stay = g.list.length - moversOf(g, id).length;
                                        return (
                                            <label
                                                key={id}
                                                className={`border rounded-xl p-3 flex items-center gap-3 ${
                                                    blocked ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-slate-50"
                                                }`}
                                            >
                                                <input
                                                    type="radio"
                                                    name={`target-${g.key}`}
                                                    value={id}
                                                    checked={targets[g.key] === id && !blocked}
                                                    disabled={Boolean(blocked) || busy}
                                                    onChange={() => setTargets(t => ({ ...t, [g.key]: id }))}
                                                />
                                                <span>
                                                    <span className="block font-medium text-slate-900">{repName(id)}</span>
                                                    <span className="block text-sm text-slate-600">
                                                        {productsOfRep(id).join(" + ")} · {loadOf(id)} customers
                                                        {stay ? ` · ${stay} already here` : ""}
                                                        {blocked ? ` · ${blocked}` : ""}
                                                        {full ? ` · Limit ${limitFor(limits, id)}, best scores are kept` : ""}
                                                    </span>
                                                </span>
                                            </label>
                                        );
                                    })}
                                    {g.reps.every(blockedReason) && (
                                        <p className="text-sm text-red-700 bg-red-50 rounded-lg p-3">
                                            No representative who handles {g.title} can take{" "}
                                            {g.list.length === 1 ? "this customer" : "these customers"} right now.
                                        </p>
                                    )}
                                </fieldset>
                            ))}

                            {callbacks.length > 0 && (
                                <p className="text-sm text-slate-700 bg-amber-50 rounded-lg p-3">
                                    Not included, because they have an open callback:{" "}
                                    {callbacks.map(c => c.name).join(", ")}. Move them from Callback Reassignments.
                                </p>
                            )}
                        </div>

                        {/* WHAT WILL HAPPEN WHEN THE REPRESENTATIVE IS FULL */}
                        <div aria-live="polite">
                            {checking && <p className="text-sm text-slate-500 mb-4">Comparing propensity scores...</p>}
                            {preview.key === choiceKey && preview.error && (
                                <p className="text-sm text-red-700 bg-red-50 rounded-lg p-3 mb-4">{preview.error}</p>
                            )}
                            {results.filter(([, r]) => r.compared).map(([id, r]) => (
                                <div key={id} className="border border-blue-200 bg-blue-50 rounded-xl p-4 mb-4 text-sm text-slate-700 space-y-3">
                                    <p>
                                        {repName(id)} can have only {r.limit} customers. {r.compared} customers were
                                        compared by propensity score and the best {r.limit} are kept.
                                    </p>
                                    <ScoreList title={`Will be assigned to ${repName(id)}`} list={r.added} />
                                    <ScoreList title="Will go back to Not assigned" list={r.released} />
                                    <ScoreList title={`Will not be moved, score is not in the best ${r.limit}`} list={r.notAdded} />
                                </div>
                            ))}
                        </div>

                        {error && (
                            <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg p-3 mb-4">{error}</p>
                        )}

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={closeWindow}
                                disabled={busy}
                                className="border px-5 py-2 rounded-lg flex-1 disabled:opacity-50"
                            >
                                {moveCount || checking ? "Cancel" : "Close"}
                            </button>
                            {moveCount > 0 && (
                                <button
                                    type="button"
                                    onClick={confirmMove}
                                    disabled={busy || checking}
                                    className="brand-gradient text-white px-5 py-2 rounded-lg flex-1 disabled:opacity-50"
                                >
                                    {busy ? "Moving..." : `Move ${plural(moveCount)}`}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {message && (
                <div
                    role="status"
                    className="fixed top-4 right-4 z-[70] bg-green-700 text-white px-5 py-3 rounded-xl shadow-xl"
                >
                    {message}
                </div>
            )}
        </div>
    );
}