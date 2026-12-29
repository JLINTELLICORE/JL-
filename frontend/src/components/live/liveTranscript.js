// Small helpers for the live call transcript (no React here).
// line = { id, speaker, text, role } ; speaker = number given by Deepgram (0 = first voice heard)

const DEEPGRAM_URL = "wss://api.deepgram.com/v1/listen";

export function deepgramUrl() {
    return `${DEEPGRAM_URL}?${new URLSearchParams({
        model: "nova-3",
        language: "en-IN",          // Indian English
        smart_format: "true",
        interim_results: "true",    // show words while the person is still speaking
        diarize_model: "latest",    // tell the two voices apart
        endpointing: "300",
        utterance_end_ms: "1000",
        mip_opt_out: "true"         // do not let Deepgram keep customer calls for training
    })}`;
}

// The first voice is the rep, unless the rep pressed "Swap names".
export const roleOf = (speaker, swapped) => ((speaker === 0) !== swapped ? "rep" : "customer");

// Deepgram sometimes gives one single word in the middle of a sentence to the other voice.
function steadySpeakers(words) {
    return words.map((w, i) => {
        const before = words[i - 1]?.speaker;
        return before !== undefined && before === words[i + 1]?.speaker && w.speaker !== before ? { ...w, speaker: before } : w;
    });
}

// Adds one finished Deepgram result. A new line starts when the voice changes or after a pause.
export function addResult(lines, result, swapped) {
    const words = steadySpeakers(result?.channel?.alternatives?.[0]?.words || []);
    const next = [...lines];

    words.forEach((w) => {
        const last = next[next.length - 1];
        const speaker = w.speaker ?? last?.speaker ?? 0;
        const text = w.punctuated_word || w.word;
        if (last && last.speaker === speaker && !last.closed) {
            next[next.length - 1] = { ...last, text: `${last.text} ${text}` };
        } else {
            next.push({ id: next.length + 1, speaker, text, role: roleOf(speaker, swapped) });
        }
    });

    if (result?.speech_final && next.length) next[next.length - 1] = { ...next[next.length - 1], closed: true };
    return next;
}

// One line for each sentence, so that a sentence can get its own speaker.
export const splitSentences = (lines) =>
    lines.flatMap((l) => l.text.split(/(?<=[.?!])\s+(?=[A-Z])/).map((text) => ({ ...l, text })));

// Neighbouring lines of the same person become one line again.
export function joinSameRole(lines) {
    return lines.reduce((out, l) => {
        const last = out[out.length - 1];
        if (last?.role === l.role) out[out.length - 1] = { ...last, text: `${last.text} ${l.text}` };
        else out.push({ ...l, id: out.length + 1 });
        return out;
    }, []);
}

export const swapRoles = (lines) =>
    lines.map((l) => ({ ...l, role: l.role === "rep" ? "customer" : "rep" }));

// "Sales Rep: ...\nCustomer: ..." — the same style that the saved call notes already use.
// Too long: the oldest lines are removed, the latest part of the call stays.
export function transcriptText(lines, maxLength = Infinity) {
    const rows = joinSameRole(lines).map((l) => `${l.role === "rep" ? "Sales Rep" : "Customer"}: ${l.text}`);
    let size = rows.reduce((sum, r) => sum + r.length + 1, 0);
    while (rows.length > 1 && size > maxLength) size -= rows.shift().length + 1;
    return rows.join("\n").slice(-maxLength);
}

// How many words the customer has said so far.
export const customerWords = (lines) =>
    lines.filter((l) => l.role === "customer").reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);