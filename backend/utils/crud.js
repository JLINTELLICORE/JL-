const express = require("express");
const crypto = require("crypto");
const prisma = require("../prismaClient");
const { authenticate } = require("../middleware/auth");

const str = (v) => (v === undefined || v === null || v === "" ? null : String(v));
const num = (v) => {
    const n = Number(v);
    return v === undefined || v === null || v === "" || !Number.isFinite(n) ? null : n;
};
const date = (v) => {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? new Date() : d;
};

async function loadRefs() {
    const [users, customers] = await Promise.all([
        prisma.user.findMany({ select: { id: true } }),
        prisma.customer.findMany({ select: { id: true } })
    ]);
    return {
        users: new Set(users.map((u) => u.id)),
        customers: new Set(customers.map((c) => c.id))
    };
}

async function saveOne(cfg, key, incoming, ctx, req, merge) {
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
        return { ok: false, reason: "Body must be an object" };
    }

    const model = prisma[cfg.model];
    const select = cfg.select;   // columns to read (undefined = all)
    let doc = incoming;

    if (merge) {
        const existing = await model.findUnique({ where: { id: key }, select });
        if (existing) {
            const base = cfg.docField ? existing[cfg.docField] || {} : existing;
            doc = { ...base, ...incoming };
        }
    }

    const cols = cfg.toDb(doc, key, ctx, req);
    if (!cols) return { ok: false, reason: "Missing required field or related record" };

    const data = cfg.docField ? { ...cols, [cfg.docField]: doc } : cols;

    // Columns the browser sync may set when CREATING a row but must never overwrite later
    // (e.g. a customer's owner is controlled by the allocation service).
    const updateData = { ...data };
    (cfg.updateOmit || []).forEach((col) => delete updateData[col]);

    // Tables with compulsory columns: update an existing row without touching those columns,
    // and create a new row only when every compulsory value is there.
    if (cfg.missingForCreate) {
        (cfg.keepWhenEmpty || []).forEach((col) => { if (updateData[col] === null) delete updateData[col]; });
        const updated = await model.updateMany({ where: { id: key }, data: updateData });
        if (updated.count) return { ok: true };

        const createData = { ...data, ...cfg.createOnly(doc) };
        const missing = cfg.missingForCreate(createData);
        if (missing.length) return { ok: false, reason: `Compulsory value missing: ${missing.join(", ")}` };
        await model.createMany({ data: [{ id: key, ...createData }] });
        return { ok: true };
    }

    await model.upsert({
        where: { id: key },
        update: updateData,
        create: { id: key, ...data }
    });

    return { ok: true };
}

function crudRouter(cfg) {
    const router = express.Router();
    const ops = cfg.operations;
    const model = () => prisma[cfg.model];
    const filterOf = (req) => (cfg.filter ? cfg.filter(req) : {});

    const toClient = (row) => {
        const doc = cfg.docField ? row[cfg.docField] : null;
        const base = doc && typeof doc === "object" ? doc : row;
        return cfg.toClient ? cfg.toClient(row, base) : base;
    };

    const fail = (res, err) => {
        console.error(err);
        res.status(500).json({ message: "Server error" });
    };

    async function removeOne(key) {
        const children = cfg.deleteChildren ? cfg.deleteChildren(key) : [];
        await prisma.$transaction([...children, model().deleteMany({ where: { id: key } })]);
    }

    router.use(authenticate);

    // Used by the frontend sync file: save many records / delete many records
    router.post("/sync", async (req, res) => {
        try {
            const { upserts = [], deletes = [] } = req.body || {};
            const ctx = await loadRefs();
            const skipped = [];
            let saved = 0;
            let deleted = 0;

            for (const item of upserts) {
                try {
                    const r = await saveOne(cfg, String(item.key), item.doc, ctx, req, false);
                    if (r.ok) saved++;
                    else skipped.push({ key: item.key, reason: r.reason });
                } catch (err) {
                    skipped.push({ key: item.key, reason: err.message });
                }
            }

            if (ops.includes("delete")) {
                for (const key of deletes) {
                    await removeOne(String(key));
                    deleted++;
                }
            }

            res.json({ saved, deleted, skipped });
        } catch (err) {
            fail(res, err);
        }
    });

    if (ops.includes("list")) {
        router.get("/", async (req, res) => {
            try {
                const orderBy =
                    typeof cfg.orderBy === "function"
                        ? cfg.orderBy(req)
                        : cfg.orderBy || [{ createdAt: "asc" }, { id: "asc" }];

                const rows = await model().findMany({ where: filterOf(req), orderBy, select: cfg.select });
                res.json(rows.map(toClient));
            } catch (err) {
                fail(res, err);
            }
        });
    }

    if (ops.includes("get")) {
        router.get("/:id", async (req, res) => {
            try {
                const row = await model().findFirst({
                    where: { AND: [{ id: req.params.id }, filterOf(req)] },
                    select: cfg.select
                });
                if (!row) return res.status(404).json({ message: "Not found" });
                res.json(toClient(row));
            } catch (err) {
                fail(res, err);
            }
        });
    }

    if (ops.includes("create")) {
        router.post("/", async (req, res) => {
            try {
                const body = req.body || {};
                const key =
                    body.id !== undefined && body.id !== null
                        ? String(body.id)
                        : crypto.randomUUID();

                const ctx = await loadRefs();
                const result = await saveOne(cfg, key, { ...body, id: body.id ?? key }, ctx, req, false);
                if (!result.ok) return res.status(400).json({ message: result.reason });

                const row = await model().findUnique({ where: { id: key }, select: cfg.select });
                res.status(201).json(toClient(row));
            } catch (err) {
                fail(res, err);
            }
        });
    }

    if (ops.includes("update")) {
        const update = async (req, res) => {
            try {
                const ctx = await loadRefs();
                const key = req.params.id;
                const result = await saveOne(cfg, key, req.body, ctx, req, true);
                if (!result.ok) return res.status(400).json({ message: result.reason });

                const row = await model().findUnique({ where: { id: key }, select: cfg.select });
                res.json(toClient(row));
            } catch (err) {
                fail(res, err);
            }
        };
        router.put("/:id", update);
        router.patch("/:id", update);
    }

    if (ops.includes("delete")) {
        router.delete("/:id", async (req, res) => {
            try {
                await removeOne(req.params.id);
                res.json({ message: "Deleted" });
            } catch (err) {
                fail(res, err);
            }
        });
    }

    return router;
}

module.exports = { crudRouter, str, num, date };