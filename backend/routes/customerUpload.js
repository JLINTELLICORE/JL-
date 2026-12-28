const express = require("express");
const crypto = require("crypto");
const prisma = require("../prismaClient");
const { authenticate, authorize } = require("../middleware/auth");
const {
    FIELDS,
    EDITABLE_FIELDS,
    cleanRow,
    compareFields,
    applyFields,
    buildCustomerDoc,
    toColumns,
    columnsForPatch,
    classifyRows,
    existingValue
} = require("../services/customerDiff");

const router = express.Router();
router.use(authenticate);
router.use(authorize("Manager", "Admin", "Super Admin"));

const MAX_ROWS = 20000;
const MAX_STORED_ROWS = 5000;   // per-row results kept with each upload batch
// One number shared by every upload: Postgres lets only one commit hold it at a time.
const UPLOAD_LOCK_KEY = 726301;
const DECISIONS = new Set(["update", "keep", "skip"]);

const makeUploadId = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
    return `UPL-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${rand}`;
};

const EXISTING_SELECT = {
    id: true,
    externalId: true,
    name: true,
    email: true,
    phone: true,
    preferredCallTime: true,
    details: true
};

// The JWT only carries id/role/email, so look the display name up for the history log.
async function actorOf(req) {
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true, email: true } });
    return { id: req.user.id, name: u?.name || u?.email || req.user.email || null };
}

const asText = (v) => (v === undefined || v === null || v === "" ? null : String(v));

function validateRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return "No rows were sent.";
    if (rows.length > MAX_ROWS) return `A single upload can contain at most ${MAX_ROWS} rows.`;
    return null;
}

const publicRecord = ({ _fields, ...rest }) => rest;

// ---------------------------------------------------------------
// POST /analyze   - compare the file with the database (changes nothing)
// ---------------------------------------------------------------
router.post("/analyze", async (req, res) => {
    try {
        const problem = validateRows(req.body?.rows);
        if (problem) return res.status(400).json({ message: problem });

        const existing = await prisma.customer.findMany({ select: EXISTING_SELECT });
        const records = classifyRows(req.body.rows, existing).map(publicRecord);

        const counts = { total: records.length, new: 0, unchanged: 0, changed: 0, conflict: 0, duplicate: 0, failed: 0 };
        records.forEach((r) => (counts[r.status] += 1));

        res.json({ counts, records });
    } catch (err) {
        console.error("customer-upload analyze:", err);
        res.status(500).json({ message: "Could not compare the file with existing customers." });
    }
});

// ---------------------------------------------------------------
// POST /commit   - save the file. decisions = { "<rowNo>": "update" | "keep" | "skip" }
// Everything happens in ONE transaction guarded by an advisory lock, so two managers
// uploading at the same time cannot create the same customer twice.
// ---------------------------------------------------------------
router.post("/commit", async (req, res) => {
    try {
        const { rows, fileName, decisions = {} } = req.body || {};
        const problem = validateRows(rows);
        if (problem) return res.status(400).json({ message: problem });

        const uploadId = makeUploadId();
        const now = new Date();
        const actor = await actorOf(req);

        const summary = await prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(726301)`;

                // Read AFTER taking the lock, so we compare against the latest data.
                const existing = await tx.customer.findMany({ select: EXISTING_SELECT });
                const classified = classifyRows(rows, existing);

                const out = {
                    uploadId,
                    totalRecords: rows.length,
                    newCustomers: 0,
                    existingIdentified: 0,
                    updatedRecords: 0,
                    unchangedRecords: 0,
                    skippedRecords: 0,
                    failedRecords: 0,
                    outcomes: []
                };
                const note = (r, outcome, extra = {}) =>
                    out.outcomes.push({ rowNo: r.rowNo, customerId: r.customerId, name: r.display?.name, outcome, ...extra });

                const toCreate = [];
                const changeRows = [];
                const usedIds = new Set(existing.map((e) => e.id.toLowerCase()));

                for (let i = 0; i < classified.length; i++) {
                    const r = classified[i];
                    const { fields } = cleanRow(rows[i]);

                    if (r.status === "failed") {
                        out.failedRecords++;
                        note(r, "failed", { reason: r.reasons.join("; ") });
                    } else if (r.status === "duplicate" || r.status === "conflict") {
                        out.skippedRecords++;
                        note(r, "skipped", { reason: r.reasons.join("; ") });
                    } else if (r.status === "unchanged") {
                        out.existingIdentified++;
                        out.unchangedRecords++;
                        note(r, "unchanged");
                    } else if (r.status === "new") {
                        let id = fields.customer_id;
                        if (!id) {
                            do {
                                id = `IMP${Date.now()}${crypto.randomBytes(2).toString("hex")}`;
                            } while (usedIds.has(id.toLowerCase()));
                        }
                        usedIds.add(id.toLowerCase());
                        const doc = {
                            ...buildCustomerDoc(fields, id),
                            uploadId,
                            uploadedAt: now.toISOString(),
                            uploadedBy: actor.id,
                            sourceFile: fileName || ""
                        };
                        toCreate.push({ rowNo: r.rowNo, record: r, data: { id, ...toColumns(doc, id), details: doc } });
                    } else if (r.status === "changed") {
                        out.existingIdentified++;
                        const choice = decisions[String(r.rowNo)];

                        if (choice === "update") {
                            const row = await tx.customer.findUnique({ where: { id: r.customerId }, select: EXISTING_SELECT });
                            if (!row) {
                                out.skippedRecords++;
                                note(r, "skipped", { reason: "Customer no longer exists" });
                                continue;
                            }
                            // Re-compare against the row we just read, so history holds true previous values.
                            const { diffs } = compareFields(row, fields);
                            if (!diffs.length) {
                                out.unchangedRecords++;
                                note(r, "unchanged");
                                continue;
                            }
                            const patch = Object.fromEntries(diffs.map((d) => [d.field, d.newValue]));
                            const doc = {
                                ...applyFields(row.details, patch),
                                lastUploadId: uploadId,
                                lastUpdatedAt: now.toISOString()
                            };
                            await tx.customer.update({
                                where: { id: row.id },
                                // owner, status, lock state and call data are deliberately NOT touched.
                                data: { ...columnsForPatch(patch), details: doc },
                                select: { id: true } // old customers have empty compulsory columns, so do not read them back
                            });
                            diffs.forEach((d) =>
                                changeRows.push({
                                    customerId: row.id,
                                    field: d.field,
                                    label: d.label,
                                    oldValue: asText(d.oldValue),
                                    newValue: asText(d.newValue),
                                    source: "upload",
                                    uploadId,
                                    changedById: actor.id,
                                    changedByName: actor.name,
                                    createdAt: now
                                })
                            );
                            out.updatedRecords++;
                            note(r, "updated", { fields: diffs.map((d) => d.label) });
                        } else if (choice === "keep") {
                            out.unchangedRecords++;
                            note(r, "kept", { reason: "Existing information kept" });
                        } else {
                            out.skippedRecords++;
                            note(r, "skipped", { reason: choice ? "Skipped by manager" : "No decision was made" });
                        }
                    }
                }

                if (toCreate.length) {
                    const created = await tx.customer.createMany({
                        data: toCreate.map((c) => c.data),
                        skipDuplicates: true
                    });
                    out.newCustomers = created.count;
                    if (created.count !== toCreate.length) {
                        // Some other process inserted the same customer meanwhile; report it, never duplicate.
                        const ids = new Set((await tx.customer.findMany({
                            where: { id: { in: toCreate.map((c) => c.data.id) }, details: { path: ["uploadId"], equals: uploadId } },
                            select: { id: true }
                        })).map((c) => c.id));
                        toCreate.forEach((c) => {
                            if (ids.has(c.data.id)) note(c.record, "added");
                            else {
                                out.skippedRecords++;
                                note(c.record, "skipped", { reason: "Customer was created by another upload at the same time" });
                            }
                        });
                    } else {
                        toCreate.forEach((c) => note(c.record, "added"));
                    }
                }

                if (changeRows.length) await tx.customerChange.createMany({ data: changeRows });

                out.outcomes.sort((a, b) => a.rowNo - b.rowNo);

                // Keep every row's result so the History "View" button can show the whole upload later.
                const byRow = new Map(classified.map((r) => [r.rowNo, r]));
                const batchRows = out.outcomes.slice(0, MAX_STORED_ROWS).map((o) => {
                    const r = byRow.get(o.rowNo) || {};
                    return {
                        rowNo: o.rowNo,
                        customerId: o.customerId || r.display?.customerId || "",
                        outcome: o.outcome,
                        reason: o.reason || "",
                        d: r.display || {},
                        diffs: (r.diffs || []).map((x) => ({
                            field: x.field,
                            label: x.label || FIELDS[x.field]?.label || x.field,
                            oldValue: x.oldValue,
                            newValue: x.newValue
                        }))
                    };
                });

                await tx.uploadBatch.create({
                    data: {
                        id: uploadId,
                        fileName: asText(fileName),
                        uploadedById: actor.id,
                        totalRows: out.totalRecords,
                        addedCount: out.newCustomers,
                        updatedCount: out.updatedRecords,
                        skippedCount: out.skippedRecords + out.failedRecords,
                        createdAt: now,
                        details: {
                            id: uploadId,
                            fileName: fileName || "",
                            uploadedBy: actor.id,
                            totalRows: out.totalRecords,
                            addedCount: out.newCustomers,
                            updatedCount: out.updatedRecords,
                            skippedCount: out.skippedRecords + out.failedRecords,
                            unchangedCount: out.unchangedRecords,
                            failedCount: out.failedRecords,
                            rows: batchRows,
                            rowsTruncated: out.outcomes.length > batchRows.length,
                            existingIdentified: out.existingIdentified,
                            createdAt: now.toISOString()
                        }
                    }
                });

                return out;
            },
            { timeout: 120000, maxWait: 20000 }
        );

        res.json(summary);
    } catch (err) {
        console.error("customer-upload commit:", err);
        res.status(500).json({ message: "The upload could not be saved. Nothing was changed." });
    }
});

// ---------------------------------------------------------------
// GET /batches/:id   - everything ONE upload did, row by row (for the History "View" button).
// Each row: outcome (added | updated | unchanged | kept | skipped | failed), the values from the file
// and the real previous / new value of every field that differed from the database.
// ---------------------------------------------------------------
const VIEW_DISPLAY = (r) => ({
    customerId: r.id,
    name: existingValue(r, "name"),
    phone: existingValue(r, "phone"),
    email: existingValue(r, "email"),
    salary: existingValue(r, "monthly_income"),
    occupation: existingValue(r, "employment_type"),
    location: existingValue(r, "city"),
    propensity: r.propensityScore ?? existingValue(r, "propensity_score_demo")
});

router.get("/batches/:id", async (req, res) => {
    try {
        const id = String(req.params.id || "").trim();
        const batch = id ? await prisma.uploadBatch.findUnique({ where: { id } }) : null;
        if (!batch) return res.status(404).json({ message: "Upload not found." });

        const meta = {
            id: batch.id,
            fileName: batch.fileName,
            createdAt: batch.createdAt,
            totalRows: batch.totalRows,
            addedCount: batch.addedCount,
            updatedCount: batch.updatedCount,
            skippedCount: batch.skippedCount,
            unchangedCount: batch.details?.unchangedCount ?? null,
            failedCount: batch.details?.failedCount ?? null
        };

        // Uploads made after this feature keep every row's result.
        const stored = batch.details?.rows;
        if (Array.isArray(stored) && stored.length) {
            return res.json({ batch: meta, rows: stored, complete: !batch.details.rowsTruncated, detailed: true });
        }

        // Older uploads only remember which customers were added / updated: rebuild those rows.
        const select = { ...EXISTING_SELECT, propensityScore: true, updatedAt: true };
        const [added, changes] = await Promise.all([
            prisma.customer.findMany({ where: { details: { path: ["uploadId"], equals: id } }, select, take: MAX_ROWS }),
            prisma.customerChange.findMany({ where: { uploadId: id }, orderBy: { createdAt: "desc" } })
        ]);
        const addedIds = new Set(added.map((c) => c.id));
        const diffsOf = {};
        changes.forEach((c) => (diffsOf[c.customerId] ||= []).push({
            field: c.field, label: c.label || c.field, oldValue: c.oldValue, newValue: c.newValue
        }));
        const updatedIds = Object.keys(diffsOf).filter((cid) => !addedIds.has(cid));
        const updated = updatedIds.length
            ? await prisma.customer.findMany({ where: { id: { in: updatedIds } }, select })
            : [];
        const rows = [
            ...added.map((r) => ({ customerId: r.id, outcome: "added", reason: "", d: VIEW_DISPLAY(r), diffs: [] })),
            ...updated.map((r) => ({ customerId: r.id, outcome: "updated", reason: "", d: VIEW_DISPLAY(r), diffs: diffsOf[r.id] || [] }))
        ].map((r, i) => ({ rowNo: i + 1, ...r }));
        res.json({ batch: meta, rows, complete: true, detailed: false });
    } catch (err) {
        console.error("customer-upload batch view:", err);
        res.status(500).json({ message: "Could not load this upload." });
    }
});

// ---------------------------------------------------------------
// GET /changes?ids=a,b,c   - stored change history (real previous / new values)
// ---------------------------------------------------------------
router.get("/changes", async (req, res) => {
    try {
        const ids = String(req.query.ids || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 2000);
        if (!ids.length) return res.json({ changes: {} });

        const rows = await prisma.customerChange.findMany({
            where: { customerId: { in: ids } },
            orderBy: { createdAt: "desc" }
        });
        const changes = {};
        rows.forEach((c) => (changes[c.customerId] ||= []).push(c));
        res.json({ changes });
    } catch (err) {
        console.error("customer-upload changes:", err);
        res.status(500).json({ message: "Could not load change history." });
    }
});

// ---------------------------------------------------------------
// GET /customers?ids=a,b   - current stored values for the upload table
// ---------------------------------------------------------------
router.get("/customers", async (req, res) => {
    try {
        const ids = String(req.query.ids || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 2000);
        if (!ids.length) return res.json({ customers: [] });
        const rows = await prisma.customer.findMany({
            where: { id: { in: ids } },
            select: { ...EXISTING_SELECT, propensityScore: true, updatedAt: true }
        });
        res.json({
            customers: rows.map((r) => ({
                customerId: r.id,
                name: existingValue(r, "name"),
                phone: existingValue(r, "phone"),
                email: existingValue(r, "email"),
                salary: existingValue(r, "monthly_income"),
                occupation: existingValue(r, "employment_type"),
                location: existingValue(r, "city"),
                propensity: r.propensityScore ?? existingValue(r, "propensity_score_demo"),
                fields: Object.fromEntries(Object.keys(FIELDS).map((f) => [f, existingValue(r, f)])),
                updatedAt: r.updatedAt
            }))
        });
    } catch (err) {
        console.error("customer-upload customers:", err);
        res.status(500).json({ message: "Could not load customers." });
    }
});

// ---------------------------------------------------------------
// PATCH /customers/:id   - manager edits one customer (validated, history recorded)
// body: { values: { monthly_income: 70000, city: "Pune" } }
// ---------------------------------------------------------------
router.patch("/customers/:id", async (req, res) => {
    try {
        const values = req.body?.values;
        if (!values || typeof values !== "object" || Array.isArray(values)) {
            return res.status(400).json({ message: "No values were sent." });
        }
        const keys = Object.keys(values);
        const bad = keys.filter((k) => !EDITABLE_FIELDS.includes(k));
        if (bad.length) return res.status(400).json({ message: `These fields cannot be edited: ${bad.join(", ")}` });
        if (!keys.length) return res.status(400).json({ message: "Nothing to change." });

        const actor = await actorOf(req);

        const result = await prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(726301)`;

                const row = await tx.customer.findUnique({ where: { id: req.params.id }, select: EXISTING_SELECT });
                if (!row) return { status: 404, body: { message: "Customer not found." } };

                // Validate the customer as it would look after the edit.
                const merged = {};
                Object.keys(FIELDS).forEach((f) => (merged[f] = existingValue(row, f)));
                keys.forEach((f) => (merged[f] = values[f]));
                const { fields, errors } = cleanRow({ ...merged, customer_id: row.id });
                if (errors.length) return { status: 422, body: { message: errors.join(". ") + "." } };

                const incoming = {};
                keys.forEach((f) => (incoming[f] = fields[f]));

                // An EMPTY value is a deliberate clear only for optional text; name/phone are validated above.
                const { diffs } = compareFields(row, incoming);
                const cleared = keys.filter(
                    (f) => String(values[f] ?? "").trim() === "" && String(existingValue(row, f) ?? "") !== "" && !["name", "phone"].includes(f)
                );
                cleared.forEach((f) =>
                    diffs.push({ field: f, label: FIELDS[f].label, oldValue: existingValue(row, f), newValue: "" })
                );
                if (!diffs.length) return { status: 200, body: { changed: 0, fields: [] } };

                // email / phone must stay unique across customers
                for (const d of diffs.filter((x) => x.field === "email" || x.field === "phone")) {
                    if (d.newValue === "") continue;
                    const others = await tx.customer.findMany({
                        where: { id: { not: row.id }, [d.field]: d.field === "email" ? String(d.newValue).toLowerCase() : String(d.newValue) },
                        select: { id: true, name: true }
                    });
                    if (others.length) {
                        return { status: 409, body: { message: `That ${d.label.toLowerCase()} already belongs to ${others[0].name} (${others[0].id}).` } };
                    }
                }

                const patch = Object.fromEntries(diffs.map((d) => [d.field, d.newValue]));
                const doc = { ...applyFields(row.details, patch), lastUpdatedAt: new Date().toISOString() };
                await tx.customer.update({
                    where: { id: row.id },
                    data: { ...columnsForPatch(patch), details: doc },
                    select: { id: true } // old customers have empty compulsory columns, so do not read them back
                });
                await tx.customerChange.createMany({
                    data: diffs.map((d) => ({
                        customerId: row.id,
                        field: d.field,
                        label: d.label,
                        oldValue: asText(d.oldValue),
                        newValue: asText(d.newValue),
                        source: "manual-edit",
                        changedById: actor.id,
                        changedByName: actor.name
                    }))
                });
                return { status: 200, body: { changed: diffs.length, fields: diffs.map((d) => d.field) } };
            },
            { timeout: 30000, maxWait: 10000 }
        );

        res.status(result.status).json(result.body);
    } catch (err) {
        console.error("customer-upload edit:", err);
        res.status(500).json({ message: "Could not save the changes." });
    }
});

module.exports = router;