// frontend/src/components/ProductAllocation.jsx
// Manager page "Customers by Product": one column per representative, customers grouped by
// product, and a checkbox on every customer. Ticking it asks which representative should take
// the customer, and offers ONLY representatives who handle that customer's product.
//
// The product rules come from the server (backend/config/productRoutes.js), which checks
// every move again (product, leave and the daily limit).

import { useEffect, useState } from "react";
import API from "../api";
import { flushSync, refreshFromDatabase } from "../dataSync";
import { activeLoad, allowedRepIds, buildCallList, limitFor, productsOfRep } from "../dailyQuota";
import { SALES_REPS } from "../allocationEngine";
import { isCallbackOpen } from "../callbackEngine";

const PAGE = 30;

const productOf = c => String(c.product_interest || "").trim() || "No product";
const byPropensity = (a, b) => (Number(b.propensity) || 0) - (Number(a.propensity) || 0);

function openCallbackIds() {
    try {
        const list = JSON.parse(localStorage.getItem("crm_followups") || "[]");
        return new Set(list.filter(isCallbackOpen).map(f => String(f.customerId)));
    } catch {
        return new Set();
    }
}

function groupByProduct(list) {
    const groups = new Map();
    list.forEach(c => {
        const product = productOf(c);
        if (!groups.has(product)) groups.set(product, []);
        groups.get(product).push(c);
    });
    return [...groups].sort((a, b) => a[0].localeCompare(b[0]));
}

function CustomerRow({ customer, checked, onTick, showProduct = false }) {
    return (
        <label className="border border-slate-200 rounded-xl p-3 flex items-start gap-3 cursor-pointer hover:bg-slate-50">
            <input
                type="checkbox"
                checked={checked}
                onChange={() => onTick(customer)}
                aria-label={`Change representative for ${customer.name}`}
                className="mt-1 h-4 w-4 shrink-0 cursor-pointer"
            />
            <span className="min-w-0">
                <span className="block font-semibold text-slate-900 break-words">{customer.name}</span>
                <span className="block text-sm text-slate-500">
                    {showProduct ? `${productOf(customer)} · ` : ""}Propensity: {customer.propensity || 0}%
                </span>
            </span>
        </label>
    );
}

export default function ProductAllocation({ customers, limits, onRefresh }) {
    const [selected, setSelected] = useState(null); // the ticked customer
    const [target, setTarget] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [shown, setShown] = useState(PAGE);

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

    const repInfo = id => limits?.reps?.find(r => r.id === id);
    const repName = id => repInfo(id)?.name || `Sales Representative ${Number(id.slice(1))}`;
    const loadOf = id => repInfo(id)?.active ?? activeLoad(customers, id);

    // Why a representative cannot take one more customer today ("" = they can).
    function blockedReason(id) {
        const info = repInfo(id);
        if (!info) return "Login not created";
        if (!info.available) return "On leave";
        if (loadOf(id) + 1 > limitFor(limits, id)) return "Daily limit reached";
        return "";
    }

    const choicesFor = c => allowedRepIds(c.product_interest, SALES_REPS).filter(id => id !== c.assignedTo);

    function tick(customer) {
        setSelected(customer);
        setTarget(choicesFor(customer).find(id => !blockedReason(id)) || "");
        setError("");
    }

    function close() {
        if (busy) return;
        setSelected(null);
        setError("");
    }

    async function confirmMove() {
        if (!selected || !target || busy) return;
        setBusy(true);
        setError("");
        try {
            await flushSync(); // finish pending browser -> database saves first
            await API.post("/allocation-manager/transfer", {
                customerIds: [String(selected.id)],
                toRepId: target,
                reason: "Changed by manager",
                lock: true // otherwise the next automatic run would move the customer back
            });
        } catch (e) {
            setError(e?.response?.data?.message || e?.message || "Could not change the representative.");
            setBusy(false);
            return;
        }

        setMessage(`${selected.name} moved to ${repName(target)}.`);
        setSelected(null);
        setBusy(false);
        try {
            await refreshFromDatabase();
            if (onRefresh) onRefresh();
        } catch (e) {
            console.error(e);
        }
    }

    const unallocated = customers.filter(c => !c.assignedTo).sort(byPropensity);
    const isTicked = c => selected?.id === c.id;

    const choices = selected ? choicesFor(selected) : [];
    const isCallback = selected ? openCallbackIds().has(String(selected.id)) : false;
    const canMove = !isCallback && choices.some(id => !blockedReason(id));

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                {SALES_REPS.map(id => {
                    // Everyone this rep still has to call, plus customers already called today.
                    const list = buildCallList(customers, id, Infinity).list;
                    const onLeave = repInfo(id)?.available === false;

                    return (
                        <section key={id} className="bg-white rounded-2xl p-4 card-shadow min-w-0">
                            <div className="flex items-start justify-between gap-2">
                                <h3 className="font-bold text-slate-900">{repName(id)}</h3>
                                <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm shrink-0">
                                    {list.length}
                                </span>
                            </div>
                            <p className="text-sm text-slate-600 mt-1">{productsOfRep(id).join(" + ")}</p>
                            {onLeave && (
                                <p className="inline-block mt-2 bg-red-100 text-red-700 px-2 py-1 rounded-lg text-xs font-medium">
                                    On leave today
                                </p>
                            )}

                            <div className="mt-4 space-y-4 max-h-[65vh] overflow-y-auto">
                                {list.length === 0 && (
                                    <p className="text-sm text-slate-500">No customers.</p>
                                )}
                                {groupByProduct(list).map(([product, items]) => (
                                    <div key={product} className="space-y-2">
                                        <p className="text-sm font-semibold text-slate-700">
                                            {product} ({items.length})
                                        </p>
                                        {items.map(c => (
                                            <CustomerRow key={c.id} customer={c} checked={isTicked(c)} onTick={tick} />
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </section>
                    );
                })}
            </div>

            {unallocated.length > 0 && (
                <section className="bg-white rounded-2xl p-4 card-shadow">
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <h3 className="font-bold text-slate-900">Not assigned to anyone</h3>
                        <span className="bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-sm">
                            {unallocated.length}
                        </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                        {unallocated.slice(0, shown).map(c => (
                            <CustomerRow key={c.id} customer={c} checked={isTicked(c)} onTick={tick} showProduct />
                        ))}
                    </div>
                    {unallocated.length > shown && (
                        <button
                            type="button"
                            onClick={() => setShown(n => n + PAGE)}
                            className="mt-4 border px-4 py-2 rounded-lg text-sm"
                        >
                            Show more
                        </button>
                    )}
                </section>
            )}

            {selected && (
                <div
                    className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
                    onClick={close}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="move-title"
                        className="bg-white rounded-2xl p-6 max-w-md w-full shadow-xl"
                        onClick={e => e.stopPropagation()}
                    >
                        <h3 id="move-title" className="text-lg font-bold text-slate-900">
                            {selected.assignedTo
                                ? "Move this customer to another representative?"
                                : "Assign this customer to a representative?"}
                        </h3>
                        <p className="text-sm text-slate-600 mt-1 mb-4">
                            {selected.name} · {productOf(selected)}
                            {selected.assignedTo ? ` · now with ${repName(selected.assignedTo)}` : ""}
                        </p>

                        {isCallback ? (
                            <p className="text-sm text-slate-700 bg-yellow-50 rounded-lg p-3 mb-4">
                                This customer has an open callback, so they can only be moved from
                                Callback Reassignments.
                            </p>
                        ) : (
                            <div className="space-y-2 mb-4">
                                {choices.map(id => {
                                    const blocked = blockedReason(id);
                                    return (
                                        <label
                                            key={id}
                                            className={`border rounded-xl p-3 flex items-center gap-3 ${
                                                blocked ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-slate-50"
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="move-target"
                                                value={id}
                                                checked={target === id}
                                                disabled={Boolean(blocked) || busy}
                                                onChange={() => setTarget(id)}
                                            />
                                            <span>
                                                <span className="block font-medium text-slate-900">{repName(id)}</span>
                                                <span className="block text-sm text-slate-500">
                                                    {productsOfRep(id).join(" + ")} · {loadOf(id)} customers
                                                    {blocked ? ` · ${blocked}` : ""}
                                                </span>
                                            </span>
                                        </label>
                                    );
                                })}
                                {!canMove && (
                                    <p className="text-sm text-red-700 bg-red-50 rounded-lg p-3">
                                        No representative who handles {productOf(selected)} can take this customer
                                        right now.
                                    </p>
                                )}
                            </div>
                        )}

                        {error && (
                            <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg p-3 mb-4">{error}</p>
                        )}

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={close}
                                disabled={busy}
                                className="border px-5 py-2 rounded-lg flex-1 disabled:opacity-50"
                            >
                                {canMove ? "Cancel" : "Close"}
                            </button>
                            {canMove && (
                                <button
                                    type="button"
                                    onClick={confirmMove}
                                    disabled={busy || !target}
                                    className="brand-gradient text-white px-5 py-2 rounded-lg flex-1 disabled:opacity-50"
                                >
                                    {busy ? "Moving..." : selected.assignedTo ? "Move customer" : "Assign customer"}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {message && (
                <div
                    role="status"
                    className="fixed bottom-4 right-4 z-[70] bg-green-700 text-white px-5 py-3 rounded-xl shadow-xl"
                >
                    {message}
                </div>
            )}
        </div>
    );
}