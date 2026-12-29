// "Transcript" option of a call: the microphone listens. When the rep clicks "End call",
// the AI checks who said each sentence, and the call result page opens with the transcript
// (Sales Rep: ... / Customer: ...) filled in as the call notes.
// No sentences are suggested and the conversation is not shown while the call is running.
import { useRef, useState } from "react";
import API from "../../api";
import LiveCallListener from "./LiveCallListener";
import { joinSameRole, splitSentences } from "./liveTranscript";

// onDone({ lines, problem }) opens the call result page.
export default function CallNoteTaker({ onDone }) {
    const [status, setStatus] = useState("idle");
    const [hasLines, setHasLines] = useState(false);
    const [writing, setWriting] = useState(false);
    const [nothingHeard, setNothingHeard] = useState(false);
    const live = useRef({ status: "idle", lines: [] });

    async function finish() {
        let lines = splitSentences(live.current.lines);
        setWriting(true);
        let problem = "";
        try {
            const { data } = await API.post("/ai/call-notes", { lines: lines.map(({ text, role }) => ({ text, role })) });
            // A name that the rep changed by hand always stays.
            lines = lines.map((l, i) => (l.fixed ? l : { ...l, role: data.roles[i] }));
        } catch (e) {
            // The call must never be lost: continue with the transcript alone.
            problem = `${e?.response?.data?.message || "The speaker names could not be checked."} The transcript is filled in, but please check who is Sales Rep and who is Customer.`;
        }
        onDone({ lines: joinSameRole(lines), problem });
    }

    function handleLines(next) {
        live.current.lines = next;
        setHasLines(next.length > 0);
    }

    function handleStatus(next) {
        const ended = live.current.status === "stopping" && next === "idle";
        live.current.status = next;
        setStatus(next);
        setNothingHeard(ended && !live.current.lines.length);
        if (ended && live.current.lines.length) finish();
    }

    return (
        <div className="space-y-5 text-slate-800">
            {writing && (
                <div role="status" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700 shadow-sm">
                    <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                    Call ended. Preparing the call notes...
                </div>
            )}

            <div hidden={writing}>
                <LiveCallListener onTranscript={handleLines} onStatus={handleStatus} stopLabel="End call" showTranscript={false} />
            </div>

            {nothingHeard && (
                <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                    No words were heard in this call. Start listening again, or continue and type the notes yourself.
                </p>
            )}

            {status === "idle" && !writing && (hasLines ? (
                // Only after the connection was lost during the call.
                <button type="button" onClick={finish} className="w-full rounded-lg bg-red-600 p-3 font-medium text-white">
                    End call
                </button>
            ) : (
                <button type="button" onClick={() => onDone({ lines: [], problem: "" })}
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm font-medium text-slate-700">
                    Continue without listening
                </button>
            ))}
        </div>
    );
}