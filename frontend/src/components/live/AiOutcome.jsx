// "AI Outcome" beside the Call Outcome: the AI reads the call notes and shows what it thinks.
// It is only shown to the rep. The rep still selects the real Call Outcome.
import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import API from "../../api";

const LABELS = { Sale: "Sale Completed" };
const COLORS = {
    "Interested": "text-blue-700",
    "Callback Requested": "text-amber-700",
    "Not Interested": "text-red-700",
    "Sale": "text-green-700",
    "Unclear": "text-slate-600"
};
const enough = (notes) => notes.trim().length >= 20;

// auto = analyse by itself when the page opens (a live transcript is there).
export default function AiOutcome({ notes, auto }) {
    const [loading, setLoading] = useState(auto && enough(notes));
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const started = useRef(false);

    async function load() {
        try {
            const { data } = await API.post("/ai/call-notes/outcome", { notes });
            setResult(data);
            setError("");
        } catch (e) {
            setError(e?.response?.data?.message || "The AI outcome is not available right now.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        if (started.current || !auto || !enough(notes)) return;
        started.current = true;
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <div>
            <p className="mb-2 font-medium">AI Outcome</p>
            <button
                type="button"
                disabled={loading || !enough(notes)}
                onClick={() => { setLoading(true); load(); }}
                title="Click to analyse the call notes again"
                className="flex w-full items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-left disabled:cursor-not-allowed"
            >
                <Sparkles size={18} className="shrink-0 text-blue-700" />
                <span aria-live="polite" className={`font-semibold ${loading || !result ? "text-slate-600" : COLORS[result.outcome]}`}>
                    {loading ? "Analysing..." : result ? LABELS[result.outcome] || result.outcome : "Get AI outcome"}
                </span>
            </button>
            {!loading && !error && result?.reason && <p className="mt-2 text-xs leading-5 text-slate-600">{result.reason}</p>}
            {!loading && error && <p className="mt-2 text-xs leading-5 text-red-700">{error}</p>}
            {!result && !loading && !error && !enough(notes) && <p className="mt-2 text-xs text-slate-500">Write the call notes first.</p>}
        </div>
    );
}