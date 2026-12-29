// Small helpers for the live call transcript (no React here).
// line = { id, speaker, text, role, closed, checked, fixed }
// speaker = voice number from Deepgram, checked = role confirmed by the AI, fixed = role changed by hand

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

// Sentences that normally only one side says in a bank call.
const REP_SAYS = /\b(calling (you )?(from|regarding|about)|this is \w+( \w+)? from|on behalf of|(our|the) bank (offers?|provides?|has|gives?)|we (are|have|offer|provide|can|give|will|also)\b|are you (interested|looking|having|planning)|do you (have|need|want|own)|would you (like|be)|(may|can|could|shall) i (know|help|explain|speak|have|send|get)|i('ll| will| can) (send|explain|help|share|arrange|call you)|let me (explain|share|tell|check)|thank you for your (time|interest)|you(r)? (are|can) (eligible|get|avail|apply))/i;
const CUSTOMER_SAYS = /\b(i('m| am) (not |very |really |also )?(interested|busy|driving|looking|in a meeting)|not interested|(don't|do not) (want|need|call)|call me|i (need|want|have|already|would like|earn)|my (salary|income|job|husband|wife)|who is (this|calling|speaking)|what('s| is| are) (the|your) (interest|rate|charge|fee|emi|process|document|amount|maximum)|how (much|many|long)|which documents|(can|could|will) you (send|call|tell|explain|give|repeat)|send me|tell me|too (high|much|costly|expensive))/i;
const SHORT_REPLY = /^(hello|hi|yes|yeah|yep|no|nope|ok|okay|sure|fine|alright|correct|right|hmm|speaking|tell me|go ahead)\b/i;

const wordsIn = (text) => text.split(/\s+/).filter(Boolean).length;

// First quick answer to "who said this?", without using the AI. The AI corrects it a moment later.
export function guessRole({ text, speaker }, before) {
    const rep = REP_SAYS.test(text);
    const customer = CUSTOMER_SAYS.test(text);
    if (rep !== customer) return rep ? "rep" : "customer";

    const last = before[before.length - 1];
    if (!last) return "rep"; // the rep makes the call
    const other = last.role === "rep" ? "customer" : "rep";

    // A question is answered by the other person, and "okay" / "yes" is a reply to the rep.
    if (/\?\s*$/.test(last.text)) return other;
    if (last.role === "rep" && wordsIn(text) <= 4 && SHORT_REPLY.test(text)) return "customer";

    // Otherwise use the voice: the same voice is the same person.
    if (speaker !== last.speaker) {
        const known = before.filter((l) => l.speaker === speaker);
        if (!known.length) return other;
        return known.filter((l) => l.role === "rep").length * 2 >= known.length ? "rep" : "customer";
    }
    return last.role;
}

// Deepgram sometimes gives one single word in the middle of a sentence to the other voice.
function steadySpeakers(words) {
    return words.map((w, i) => {
        const before = words[i - 1]?.speaker;
        return before !== undefined && before === words[i + 1]?.speaker && w.speaker !== before ? { ...w, speaker: before } : w;
    });
}

let lastId = 0;
const newId = () => ++lastId;

// Adds one finished Deepgram result. A new line starts when the voice changes or after a pause.
export function addResult(lines, result) {
    const words = steadySpeakers(result?.channel?.alternatives?.[0]?.words || []);
    const next = [...lines];

    const parts = [];
    words.forEach((w) => {
        const speaker = w.speaker ?? parts.at(-1)?.speaker ?? next.at(-1)?.speaker ?? 0;
        const text = w.punctuated_word || w.word;
        if (parts.at(-1)?.speaker === speaker) parts.at(-1).text += ` ${text}`;
        else parts.push({ speaker, text });
    });

    parts.forEach((part) => {
        const last = next.at(-1);
        const joins = last && last.speaker === part.speaker && !last.closed;
        const line = joins ? { ...last, text: `${last.text} ${part.text}` } : { ...part, id: newId() };
        if (joins) next.pop();
        if (!line.fixed) line.role = guessRole(line, next);
        next.push(line);
    });

    if (result?.speech_final && next.length) next[next.length - 1] = { ...next[next.length - 1], closed: true };
    return next;
}

// Puts the answer of the AI into the transcript. `sent` are the sentences the AI saw and
// `roles` its answers. Lines that came later, or that the rep changed by hand, stay the same.
// If one line has sentences of both people, it becomes two lines.
export function applyRoles(lines, sent, roles) {
    const byLine = new Map();
    sent.forEach((x, i) => byLine.set(x.id, [...(byLine.get(x.id) || []), { ...x, role: roles[i] || x.role }]));
    return lines.flatMap((l) => {
        if (l.fixed || !byLine.has(l.id)) return [l];
        return joinSameRole(byLine.get(l.id)).map((x, i) => ({ ...x, id: i ? newId() : l.id, checked: true, closed: true }));
    });
}

// One line for each sentence, so that a sentence can get its own speaker.
export const splitSentences = (lines) =>
    lines.flatMap((l) => l.text.split(/(?<=[.?!])\s+(?=[A-Z])/).map((text) => ({ ...l, text })));

// Neighbouring lines of the same person become one line again.
export function joinSameRole(lines) {
    return lines.reduce((out, l) => {
        const last = out[out.length - 1];
        if (last?.role === l.role) out[out.length - 1] = { ...last, text: `${last.text} ${l.text}` };
        else out.push({ ...l });
        return out;
    }, []);
}

export const swapRoles = (lines) =>
    lines.map((l) => ({ ...l, role: l.role === "rep" ? "customer" : "rep", fixed: true }));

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
    lines.filter((l) => l.role === "customer").reduce((n, l) => n + wordsIn(l.text), 0);