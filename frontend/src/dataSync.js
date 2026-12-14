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

function enqueue(task) {
    chain = chain.then(task).catch((err) => {
        console.error(
            "Database sync failed:",
            err?.response?.data?.message || err.message
        );
    });
}

function queueSync(c, items, force = false) {
    if (!ready && !force) return;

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

    enqueue(async () => {
        for (let i = 0; i < upserts.length; i += 50) {
            const res = await API.post(url, { upserts: upserts.slice(i, i + 50), deletes: [] });
            if (res.data?.skipped?.length) {
                console.warn("Some records were not saved to the database:", c.key, res.data.skipped);
            }
        }
        if (deletes.length) await API.post(url, { upserts: [], deletes });
    });
}

// Every localStorage.setItem on a synced key is also saved to PostgreSQL.
if (!Storage.prototype.__crmPatched) {
    Storage.prototype.setItem = function (key, value) {
        rawSet.call(this, key, value);
        const c = byKey[key];
        if (c && this === window.localStorage) queueSync(c, parse(value));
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
        rawSet.call(localStorage, c.key, JSON.stringify(docs));
        snapshots[c.key] = new Map(docs.map((d) => [c.id(d), JSON.stringify(d)]));
    }
    window.dispatchEvent(new Event("crm-customers-updated"));
}

// Call after login / session check, BEFORE the app shows data.
export async function loadFromDatabase() {
    if (!localStorage.getItem("crm_token")) return;

    try {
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
                rawSet.call(localStorage, c.key, JSON.stringify(fetched[c.key]));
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