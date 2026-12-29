import API from "./api";

// Each browser storage key is copied to its backend route.
// Order matters: customers must be saved before things that refer to them.
const COLLECTIONS = [
    { key: "crm_customers", path: "/customers", id: (i) => String(i.id), del: true },
    { key: "crm_followups", path: "/followups", id: (i) => String(i.id), del: true },
    { key: "crm_requests", path: "/requests", id: (i) => String(i.id), del: true },
    { key: "crm_pipelines", path: "/pipelines", id: (i) => String(i.id), del: true },
    { key: "crm_call_logs", path: "/call-logs", id: (i) => String(i.id), del: false },
    {
        key: "crm_intent_verifications",
        path: "/ai-history",
        query: "?historyType=intent-verification",
        id: (i) => "iv-" + i.callId,
        del: false
    },
    {
        key: "crescendo_ai_history",
        path: "/ai-history",
        query: "?historyType=assistant",
        id: (i) => "ai-" + i.id,
        del: false
    },
    {
        key: "crm_allocation_log",
        path: "/allocations",
        id: (i) => "al-" + i.customerId + "|" + i.at + "|" + i.to,
        del: false
    },
    { key: "crm_upload_batches", path: "/upload-batches", id: (i) => String(i.id), del: false },
];

const byKey = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c]));
const rawSet = Storage.prototype.setItem;
const snapshots = {};
let ready = false;
let chain = Promise.resolve();

function parse(value) {
    try {
        const v = JSON.parse(value);
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
}

// ---------- RECORDS THAT ARE NOT IN THE DATABASE YET ----------
// A call that could not be sent must never be lost. It is kept in this browser and sent again
// every 20 seconds, and at the next login of the same user, until the database has it.
const KEEP = ["crm_call_logs", "crm_followups", "crm_requests", "crm_intent_verifications", "crescendo_ai_history"];
const UNSENT_KEY = "crm_unsent_records";
const RETRY_MS = 20000;
let retryTimer = null;

function currentUserId() {
    try {
        const part = localStorage.getItem("crm_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        return String(JSON.parse(atob(part)).id);
    } catch {
        return "";
    }
}

// item = { user, store, key, doc, reason }
const readUnsent = () => parse(localStorage.getItem(UNSENT_KEY));
const mine = (item) => item.user === currentUserId();

function writeUnsent(items) {
    rawSet.call(localStorage, UNSENT_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event("crm-sync-status"));
}

function keepUnsent(c, upserts) {
    if (!KEEP.includes(c.key) || !upserts.length) return;
    const user = currentUserId();
    if (!user) return;
    const keys = new Set(upserts.map((u) => u.key));
    writeUnsent([
        ...readUnsent().filter((i) => !(i.user === user && i.store === c.key && keys.has(i.key))),
        ...upserts.map((u) => ({ user, store: c.key, key: u.key, doc: u.doc, reason: "" }))
    ]);
}

// Removes what the database accepted. A record that changed again meanwhile stays.
function markSent(c, sent, skipped, user) {
    const refused = new Map(skipped.map((s) => [String(s.key), s.reason || "The database refused it"]));
    const docs = new Map(sent.map((u) => [u.key, JSON.stringify(u.doc)]));
    writeUnsent(
        readUnsent().flatMap((i) => {
            if (i.user !== user || i.store !== c.key || !docs.has(i.key)) return [i];
            if (refused.has(i.key)) return [{ ...i, reason: refused.get(i.key) }];
            return docs.get(i.key) === JSON.stringify(i.doc) ? [] : [i];
        })
    );
}

function markFailed(c, sent, user, err) {
    const keys = new Set(sent.map((u) => u.key));
    const reason = !err?.response
        ? "The server cannot be reached."
        : err.response.data?.message || `The server gave error ${err.response.status}.`;
    writeUnsent(readUnsent().map((i) => (i.user === user && i.store === c.key && keys.has(i.key) ? { ...i, reason } : i)));
    clearTimeout(retryTimer);
    retryTimer = setTimeout(retryUnsent, RETRY_MS);
}

async function sendUpserts(c, upserts) {
    const user = currentUserId();
    try {
        const res = await API.post(`${c.path}/sync${c.query || ""}`, { upserts, deletes: [] });
        const skipped = res.data?.skipped || [];
        if (skipped.length) console.warn("Some records were not saved to the database:", c.key, skipped);
        if (KEEP.includes(c.key)) markSent(c, upserts, skipped, user);
    } catch (err) {
        if (KEEP.includes(c.key)) markFailed(c, upserts, user, err);
        throw err;
    }
}

// Sends everything that is still waiting for the logged-in user.
export function retryUnsent() {
    clearTimeout(retryTimer);
    KEEP.forEach((store) => {
        enqueue(async () => {
            const waiting = readUnsent().filter((i) => mine(i) && i.store === store).map(({ key, doc }) => ({ key, doc }));
            for (let i = 0; i < waiting.length; i += 50) await sendUpserts(byKey[store], waiting.slice(i, i + 50));
        });
    });
    return chain;
}

// null, or { count, reason } for the message on the screen. Records being sent right now have no reason yet.
export function getSyncProblem() {
    const failed = readUnsent().filter((i) => mine(i) && i.reason);
    return failed.length ? { count: failed.length, reason: failed[failed.length - 1].reason } : null;
}

// The database copy plus the records that are still waiting.
function withUnsent(c, docs) {
    const waiting = readUnsent().filter((i) => mine(i) && i.store === c.key);
    if (!waiting.length) return docs;
    const keys = new Set(waiting.map((i) => i.key));
    return [...docs.filter((d) => !keys.has(c.id(d))), ...waiting.map((i) => i.doc)];
}

function enqueue(task) {
    chain = chain.then(task).catch((err) => {
        console.error(
            "Database sync failed:",
            err?.response?.data?.message || err.message
        );
    });
}

function queueSync(c, items, force = false, before = []) {
    if (!ready && !force) {
        // The database could not be loaded at login: keep the new records and send them later.
        const old = new Map(before.map((d) => [c.id(d), JSON.stringify(d)]));
        const changed = items.filter((d) => d && typeof d === "object" && old.get(c.id(d)) !== JSON.stringify(d));
        if (KEEP.includes(c.key) && changed.length && currentUserId()) {
            keepUnsent(c, changed.map((doc) => ({ key: c.id(doc), doc })));
            retryUnsent();
        }
        return;
    }

    const prev = snapshots[c.key] || new Map();
    const current = new Map();

    items.forEach((doc) => {
        if (doc && typeof doc === "object") current.set(c.id(doc), doc);
    });

    const upserts = [];
    for (const [key, doc] of current) {
        if (prev.get(key) !== JSON.stringify(doc)) upserts.push({ key, doc });
    }

    const deletes = c.del ? [...prev.keys()].filter((k) => !current.has(k)) : [];

    snapshots[c.key] = new Map(
        [...current].map(([k, d]) => [k, JSON.stringify(d)])
    );

    if (!upserts.length && !deletes.length) return;

    const url = `${c.path}/sync${c.query || ""}`;

    keepUnsent(c, upserts);

    enqueue(async () => {
        for (let i = 0; i < upserts.length; i += 50) await sendUpserts(c, upserts.slice(i, i + 50));
        if (deletes.length) await API.post(url, { upserts: [], deletes });
    });
}

// Every localStorage.setItem on a synced key is also saved to PostgreSQL.
if (!Storage.prototype.__crmPatched) {
    Storage.prototype.setItem = function (key, value) {
        const c = this === window.localStorage ? byKey[key] : null;
        const before = c && !ready ? parse(this.getItem(key)) : [];
        rawSet.call(this, key, value);
        if (c) queueSync(c, parse(value), false, before);
    };
    Storage.prototype.__crmPatched = true;
}

// Wait until every queued browser->database save has finished.
export function flushSync() {
    return chain;
}

// Re-read some collections from the database (e.g. after the server changed allocations)
// without pushing anything back.
export async function refreshFromDatabase(keys = ["crm_customers", "crm_allocation_log"]) {
    if (!localStorage.getItem("crm_token")) return;
    await chain;
    for (const key of keys) {
        const c = byKey[key];
        if (!c) continue;
        const res = await API.get(c.path + (c.query || ""));
        const docs = Array.isArray(res.data) ? res.data : [];
        rawSet.call(localStorage, c.key, JSON.stringify(withUnsent(c, docs)));
        snapshots[c.key] = new Map(docs.map((d) => [c.id(d), JSON.stringify(d)]));
    }
    window.dispatchEvent(new Event("crm-customers-updated"));
}

// Call after login / session check, BEFORE the app shows data.
export async function loadFromDatabase() {
    if (!localStorage.getItem("crm_token")) return;

    try {
        // First send what an earlier session could not save.
        if (readUnsent().some(mine)) await retryUnsent();

        const fetched = {};
        for (const c of COLLECTIONS) {
            const res = await API.get(c.path + (c.query || ""));
            fetched[c.key] = Array.isArray(res.data) ? res.data : [];
        }

        // Empty database = first run: upload this browser's existing data.
        // Otherwise the database wins and refreshes the browser copy.
        const firstRun = fetched["crm_customers"].length === 0;

        for (const c of COLLECTIONS) {
            if (firstRun) {
                snapshots[c.key] = new Map();
                const local = parse(localStorage.getItem(c.key));
                if (local.length) queueSync(c, local, true);
            } else {
                rawSet.call(localStorage, c.key, JSON.stringify(withUnsent(c, fetched[c.key])));
                snapshots[c.key] = new Map(
                    fetched[c.key].map((d) => [c.id(d), JSON.stringify(d)])
                );
            }
        }

        ready = true;
    } catch (err) {
        console.error("Could not load data from the database:", err);
    }
}