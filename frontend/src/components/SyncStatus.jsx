// Small message at the bottom of the screen when some records are not in the database yet.
import { useEffect, useState } from "react";
import { getSyncProblem, retryUnsent } from "../dataSync";

export default function SyncStatus() {
    const [problem, setProblem] = useState(getSyncProblem);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const update = () => setProblem(getSyncProblem());
        window.addEventListener("crm-sync-status", update);
        update();
        return () => window.removeEventListener("crm-sync-status", update);
    }, []);

    if (!problem) return null;

    return (
        <div role="alert" className="fixed bottom-4 left-1/2 z-[100] flex w-[min(92vw,640px)] -translate-x-1/2 items-center gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 shadow-lg">
            <p className="min-w-0 flex-1">
                <b>{problem.count} {problem.count === 1 ? "record is" : "records are"} not saved in the database yet.</b>{" "}
                The Manager cannot see {problem.count === 1 ? "it" : "them"}. Reason: {problem.reason}
            </p>
            <button type="button" disabled={busy}
                onClick={async () => { setBusy(true); await retryUnsent(); setBusy(false); }}
                className="shrink-0 rounded-lg border border-red-300 bg-white px-3 py-2 font-medium disabled:opacity-50">
                {busy ? "Trying..." : "Try again"}
            </button>
        </div>
    );
}