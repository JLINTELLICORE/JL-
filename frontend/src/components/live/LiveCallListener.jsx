// Live call: the laptop microphone listens, the words appear as text, and after the
// customer speaks the AI gives the next sentence for the representative.
//
//   microphone -> Deepgram (speech to text) -> transcript -> Groq (next sentence)
//
import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Lightbulb, Mic, Square } from "lucide-react";
import API from "../../api";
import { addResult, applyRoles, customerWords, deepgramUrl, guessRole, splitSentences, swapRoles, transcriptText } from "./liveTranscript";

// Groq's free plan has a small daily limit, so do not ask more often than this.
const SECONDS_BETWEEN_SUGGESTIONS = 10;
const HISTORY_FOR_AI = 5000; // characters

// The AI checks who is speaking at most this often, with the latest sentences.
const SECONDS_BETWEEN_ROLE_CHECKS = 15;
const SENTENCES_FOR_ROLE_CHECK = 40;

const now = () => Date.now();

function micError(e) {
    if (e?.name === "NotAllowedError") return "Microphone is blocked. Click the lock icon near the website address, allow the microphone, and try again.";
    if (e?.name === "NotFoundError") return "No microphone was found on this computer.";
    if (e?.name === "NotReadableError") return "The microphone is being used by another app. Close that app and try again.";
    return e?.response?.data?.message || "Could not start the live transcript. Please try again.";
}

// Rep on the right in blue, Customer on the left in grey, like a chat.
// Without onSwap the words are still being spoken.
function Bubble({ line, onSwap }) {
    const rep = line.role === "rep";
    return (
        <div className={`flex ${rep ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-xl border px-4 py-3 ${rep ? "border-blue-200 bg-blue-50" : "border-slate-200 bg-slate-100"} ${onSwap ? "" : "opacity-60"}`}>
                <div className="flex items-center justify-between gap-4">
                    <span className={`text-xs font-bold ${rep ? "text-blue-800" : "text-slate-700"}`}>{rep ? "Rep" : "Customer"}</span>
                    {onSwap
                        ? <button type="button" onClick={onSwap} style={{ fontSize: 12 }} className="text-slate-500 underline hover:text-slate-800">Change to {rep ? "Customer" : "Rep"}</button>
                        : <span className="text-xs text-slate-500">speaking...</span>}
                </div>
                <p className="mt-1 break-words text-sm leading-6 text-slate-900">{line.text}</p>
            </div>
        </div>
    );
}

// askAI(history, isOpening) returns { suggestedLine, customerIntent, coachingTip }
// Without askAI only the transcript is shown (used by CallNoteTaker).
export default function LiveCallListener({ askAI, onTranscript, onActive, onStatus, stopLabel = "Stop listening", showTranscript = true }) {
    const [status, setStatusValue] = useState("idle"); // idle | starting | listening | stopping
    const [lines, setLines] = useState([]);
    const [interim, setInterim] = useState(null); // words being spoken now: { text, role }
    const [quiet, setQuiet] = useState(false);
    const [suggestion, setSuggestion] = useState(null);
    const [thinking, setThinking] = useState(false);
    const [auto, setAuto] = useState(true);
    const [error, setError] = useState("");
    const [aiError, setAiError] = useState("");

    // Live values for the microphone and socket callbacks.
    const live = useRef({ lines: [], auto: true, checking: false, checkedAt: 0, checkFails: 0, roleTimer: null, session: null, mounted: false,
        asking: false, askedAt: 0, askedWords: 0, timer: null });
    const boxRef = useRef(null);

    function setStatus(next) {
        setStatusValue(next);
        onStatus?.(next);
    }

    function changeLines(next) {
        live.current.lines = next;
        setLines(next);
        onTranscript?.(next);
    }

    async function suggest(isOpening = false) {
        const s = live.current;
        if (!askAI || s.asking) return;
        clearTimeout(s.timer);
        s.asking = true;
        s.askedAt = now();
        s.askedWords = customerWords(s.lines);
        setThinking(true);
        setAiError("");
        try {
            const result = await askAI(transcriptText(s.lines, HISTORY_FOR_AI), isOpening);
            if (s.mounted) setSuggestion(result);
        } catch (e) {
            if (s.mounted) setAiError(e?.response?.data?.message || "Could not get the next sentence. The transcript is still running.");
        } finally {
            s.asking = false;
            if (s.mounted) {
                setThinking(false);
                autoSuggest(); // the customer may have spoken while the AI was thinking
            }
        }
    }

    // Called when somebody stops speaking.
    function autoSuggest() {
        const s = live.current;
        clearTimeout(s.timer);
        if (!askAI || !s.auto || !s.session || s.asking) return;
        if (s.lines[s.lines.length - 1]?.role !== "customer") return;
        if (customerWords(s.lines) - s.askedWords < 2) return; // only "hmm" or "ok"

        const wait = s.askedAt + SECONDS_BETWEEN_SUGGESTIONS * 1000 - now();
        if (wait > 0) s.timer = setTimeout(autoSuggest, wait);
        else suggest();
    }

    // The AI reads the conversation and corrects who is Rep and who is Customer during the call.
    async function checkRoles() {
        const s = live.current;
        clearTimeout(s.roleTimer);
        if (!showTranscript || !s.session || s.checking || s.checkFails >= 3) return; // hidden: CallNoteTaker checks once at the end

        const sent = splitSentences(s.lines.filter((l) => l.closed)).slice(-SENTENCES_FOR_ROLE_CHECK);
        if (sent.length < 2 || sent.every((l) => l.checked || l.fixed)) return;

        const wait = s.checkedAt + SECONDS_BETWEEN_ROLE_CHECKS * 1000 - now();
        if (wait > 0) {
            s.roleTimer = setTimeout(checkRoles, wait);
            return;
        }

        s.checking = true;
        s.checkedAt = now();
        try {
            const { data } = await API.post("/ai/call-notes", { lines: sent.map(({ text, role }) => ({ text, role })) });
            s.checkFails = 0;
            if (s.mounted && s.session) {
                changeLines(applyRoles(s.lines, sent, data.roles));
                autoSuggest(); // a line may have become a customer line
            }
        } catch {
            s.checkFails += 1; // the quick rules continue to give the names
        } finally {
            s.checking = false;
            if (s.mounted) checkRoles();
        }
    }

    function closeSession(session) {
        clearTimeout(session.quietTimer);
        clearTimeout(session.closeTimer);
        if (session.recorder && session.recorder.state !== "inactive") session.recorder.stop();
        session.stream?.getTracks().forEach((t) => t.stop());
        if (session.socket && session.socket.readyState <= 1) session.socket.close();
        if (live.current.session === session) {
            live.current.session = null;
            clearTimeout(live.current.timer);
            clearTimeout(live.current.roleTimer);
            if (live.current.mounted) {
                setStatus("idle");
                setInterim(null);
                setQuiet(false);
            }
        }
    }

    function onMessage(session, event) {
        if (live.current.session !== session) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return; }

        if (data.type === "UtteranceEnd") {
            live.current.lines = live.current.lines.map((l) => (l.closed ? l : { ...l, closed: true }));
            checkRoles();
            return autoSuggest();
        }
        if (data.type !== "Results") return;

        const text = data.channel?.alternatives?.[0]?.transcript || "";
        if (text) {
            clearTimeout(session.quietTimer);
            setQuiet(false);
        }
        if (!data.is_final) {
            if (text) {
                const speaker = data.channel.alternatives[0].words?.at(-1)?.speaker ?? live.current.lines.at(-1)?.speaker ?? 0;
                setInterim({ text, role: guessRole({ text, speaker }, live.current.lines) });
            }
            return;
        }
        setInterim(null);
        if (text) changeLines(addResult(live.current.lines, data));
        if (data.speech_final) {
            autoSuggest();
            checkRoles();
        }
    }

    async function start() {
        if (live.current.session) return;
        const session = {};
        live.current.session = session;
        const cancelled = () => live.current.session !== session;
        setStatus("starting");
        setError("");

        try {
            if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
                throw { response: { data: { message: "This browser cannot use the microphone here. Open the website in Google Chrome." } } };
            }
            // The phone is on speaker near the laptop, so the browser must not remove its sound as "noise".
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true }
            });
            session.stream = stream;
            if (cancelled()) return closeSession(session);

            const { data } = await API.post("/ai/speech-token");
            if (cancelled()) return closeSession(session);

            const socket = new WebSocket(deepgramUrl(), ["bearer", data.token]);
            session.socket = socket;

            socket.onopen = () => {
                if (cancelled()) return closeSession(session);
                const type = "audio/webm;codecs=opus";
                const recorder = new MediaRecorder(stream, MediaRecorder.isTypeSupported(type) ? { mimeType: type } : undefined);
                session.recorder = recorder;
                recorder.ondataavailable = (e) => {
                    if (e.data.size && socket.readyState === WebSocket.OPEN) socket.send(e.data);
                };
                recorder.onstop = () => {
                    // Ask for the last words before the connection closes.
                    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "CloseStream" }));
                };
                recorder.start(250);
                session.quietTimer = setTimeout(() => setQuiet(true), 15000);

                // A new connection counts voices from 0 again, so earlier lines must stay as they are.
                live.current.lines = live.current.lines.map((l) => ({ ...l, closed: true }));
                setStatus("listening");
                onActive?.();
                if (!live.current.lines.length) suggest(true);
            };
            socket.onmessage = (e) => onMessage(session, e);
            socket.onclose = () => {
                if (!cancelled() && !session.stopping) {
                    setError("The live transcript stopped. Your text is safe. Click Start listening to continue.");
                }
                closeSession(session);
            };
        } catch (e) {
            if (!cancelled()) setError(micError(e));
            closeSession(session);
        }
    }

    function stop() {
        const session = live.current.session;
        if (!session) return;
        session.stopping = true;
        if (session.recorder?.state !== "recording") return closeSession(session);
        setStatus("stopping");
        session.recorder.stop();
        session.stream.getTracks().forEach((t) => t.stop());
        session.closeTimer = setTimeout(() => closeSession(session), 3000);
    }

    // Leaving this screen always switches the microphone off.
    useEffect(() => {
        const s = live.current;
        s.mounted = true;
        return () => {
            s.mounted = false;
            clearTimeout(s.timer);
            clearTimeout(s.roleTimer);
            if (s.session) {
                s.session.stopping = true;
                closeSession(s.session);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const box = boxRef.current;
        if (box) box.scrollTop = box.scrollHeight;
    }, [lines, interim]);

    const swapAll = () => {
        changeLines(swapRoles(live.current.lines));
        autoSuggest();
    };
    const swapOne = (id) =>
        changeLines(live.current.lines.map((l) => (l.id === id ? { ...l, role: l.role === "rep" ? "customer" : "rep", fixed: true } : l)));

    const on = status === "listening";

    return (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-bold text-slate-900">Live Call</h3>
                    <p className="text-sm text-slate-500 mt-1">
                        {on ? "Listening. Keep the phone on speaker near the laptop." : "Put the phone on speaker near the laptop, then start listening."}
                    </p>
                </div>

                {on || status === "stopping" ? (
                    <button type="button" onClick={stop} disabled={!on}
                        className="flex items-center gap-2 rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
                        <Square size={16} /> {on ? stopLabel : "Stopping..."}
                    </button>
                ) : (
                    <button type="button" onClick={start} disabled={status === "starting"}
                        className="brand-gradient flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
                        <Mic size={16} /> {status === "starting" ? "Starting..." : "Start listening"}
                    </button>
                )}
            </div>

            {!on && !lines.length && (
                <p className="px-5 pb-5 -mt-2 text-xs text-slate-500">
                    Tell the customer that this call is being converted to text.
                </p>
            )}

            {error && <p role="alert" className="mx-5 mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {quiet && on && (
                <p className="mx-5 mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                    No voice heard yet. Move the phone closer, increase its volume, and check the laptop microphone.
                </p>
            )}

            {(on || lines.length > 0) && (
                <>
                    {/* NEXT SENTENCE */}
                    {askAI && <div className="border-y border-blue-100 bg-blue-50 p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="flex items-center gap-2 text-sm font-semibold text-blue-800">
                                <Lightbulb size={16} /> Say this next
                            </p>
                            <label className="flex items-center gap-2 text-xs text-slate-600">
                                <input type="checkbox" checked={auto} onChange={(e) => {
                                    setAuto(e.target.checked);
                                    live.current.auto = e.target.checked;
                                    autoSuggest();
                                }} />
                                Suggest automatically
                            </label>
                        </div>

                        <p aria-live="polite" className="mt-3 text-lg font-medium leading-8 text-slate-900">
                            {suggestion?.suggestedLine || (thinking ? "Preparing the first sentence..." : "The next sentence will appear after the customer speaks.")}
                        </p>
                        {suggestion?.coachingTip && <p className="mt-2 text-sm text-slate-600">Tip: {suggestion.coachingTip}</p>}
                        {aiError && <p className="mt-3 text-sm text-red-700">{aiError}</p>}

                        <button type="button" onClick={() => suggest(!lines.length)} disabled={thinking}
                            className="mt-4 rounded-lg border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 disabled:opacity-50">
                            {thinking ? "Thinking..." : "Get next sentence now"}
                        </button>
                    </div>}

                    {/* TRANSCRIPT */}
                    {showTranscript && <div className="p-5">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                            <p className="text-sm font-semibold text-slate-900">Transcript</p>
                            {lines.length > 0 && (
                                <button type="button" onClick={swapAll} className="flex items-center gap-1 text-xs font-medium text-blue-700">
                                    <ArrowLeftRight size={14} /> Swap Rep and Customer
                                </button>
                            )}
                        </div>

                        <div ref={boxRef} className="max-h-80 space-y-3 overflow-y-auto">
                            {lines.map((l) => <Bubble key={l.id} line={l} onSwap={() => swapOne(l.id)} />)}
                            {interim && <Bubble line={interim} />}
                            {!lines.length && !interim && <p className="text-sm text-slate-500">Words will appear here when someone speaks.</p>}
                        </div>
                    </div>}

                    {!showTranscript && on && (
                        <p className="flex items-center gap-3 border-t border-slate-200 p-5 text-sm text-slate-700">
                            <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-red-600" />
                            {lines.length || interim
                                ? "The conversation is being heard. The call notes will come when you end the call."
                                : "Waiting for someone to speak..."}
                        </p>
                    )}
                </>
            )}
        </div>
    );
}