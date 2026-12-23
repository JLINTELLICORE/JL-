// backend/services/allocationRepo.js
// Production repository: all allocation database access lives here.

const crypto = require("crypto");

const LOCK_KEY = 7301001; // arbitrary app-wide advisory lock id for "allocation"
const CLOSED_CALLBACK = new Set(["Completed", "Missed", "Customer Unavailable"]);

const dayOf = (v) => String(v || "").slice(0, 10);

function makeRepo(prisma) {
    const build = (db) => ({
        // One allocation operation at a time across the whole database (released at commit).
        async lockAllocation() {
            await db.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
        },

        async getSetting() {
            const row = await db.allocationSetting.upsert({
                where: { id: "default" },
                update: {},
                create: { id: "default", threshold: 30 }
            });
            return {
                threshold: row.threshold,
                lastAvailableReps: Array.isArray(row.lastAvailableReps) ? row.lastAvailableReps : null,
                                lastKnownReps: Array.isArray(row.lastKnownReps) ? row.lastKnownReps : null,
                lastRunAt: row.lastRunAt
            };
        },

        async saveSetting(patch) {
            const data = {};
            if (patch.threshold !== undefined) data.threshold = patch.threshold;
            if (patch.lastAvailableReps !== undefined) data.lastAvailableReps = patch.lastAvailableReps;
            if (patch.lastKnownReps !== undefined) data.lastKnownReps = patch.lastKnownReps;
            if (patch.lastRunAt !== undefined) data.lastRunAt = patch.lastRunAt;
            if (patch.updatedById !== undefined) data.updatedById = patch.updatedById;
            await db.allocationSetting.upsert({
                where: { id: "default" },
                update: data,
                create: { id: "default", ...data }
            });
        },

        async getReps() {
            return db.user.findMany({
                where: { role: "Sales", isActive: true },
                select: { id: true, name: true },
                orderBy: { id: "asc" }
            });
        },

        // REP ids on APPROVED leave covering `today` (YYYY-MM-DD).
        // Reads both places the app stores leave: Sales requests (type Leave) and LeaveRequest.
        async getRepsOnLeave(today) {
            const ids = new Set();

            const requests = await db.salesRequest.findMany({
                where: { requestType: "Leave", status: "Approved" },
                select: { requesterId: true, details: true }
            });
            for (const r of requests) {
                const d = r.details || {};
                const rep = String(d.salesId ?? r.requesterId ?? "");
                if (rep && dayOf(d.from) && dayOf(d.to) && dayOf(d.from) <= today && today <= dayOf(d.to)) ids.add(rep);
            }

            const start = new Date(`${today}T00:00:00`);
            const end = new Date(`${today}T23:59:59.999`);
            const leaves = await db.leaveRequest.findMany({
                where: { status: "Approved", startDate: { lte: end }, endDate: { gte: start } },
                select: { userId: true }
            });
            leaves.forEach((l) => ids.add(l.userId));

            return [...ids];
        },

                    async getCustomers() {
            const rows = await db.customer.findMany({
                select: {
                    id: true, name: true, assignedToId: true, propensityScore: true, status: true,
                    isLocked: true, lockReason: true, lockedById: true, createdAt: true,
                    details: true
                }
            });
            // Which REPs have called each customer (used to keep a customer with the cover REP that called it).
            const calls = await db.callLog.findMany({ select: { customerId: true, salesRepId: true } });
            const calledBy = new Map();
            for (const call of calls) {
                if (!calledBy.has(call.customerId)) calledBy.set(call.customerId, new Set());
                calledBy.get(call.customerId).add(call.salesRepId);
            }
            return rows.map((c) => ({
                id: c.id,
                name: c.name,
                assignedTo: c.assignedToId,
                score: c.propensityScore ?? 0,
                status: c.status,
                isLocked: c.isLocked,
                lockReason: c.lockReason,
                lockedById: c.lockedById,
                createdAt: c.createdAt,
                // Product the customer was imported with (used by product routing).
                product: (c.details && c.details.product_interest) || null,
                calledBy: [...(calledBy.get(c.id) || [])]
            }));
        },

        // Customers with an OPEN customer-callback (same rule as the database trigger).
        async getCallbackCustomerIds() {
            const rows = await db.followUp.findMany({
                where: { status: { not: "Completed" } },
                select: { customerId: true, details: true }
            });
            const ids = new Set();
            for (const f of rows) {
                const d = f.details || {};
                if (d.isCustomerCallback === true && !CLOSED_CALLBACK.has(d.callbackStatus || "Pending")) {
                    ids.add(f.customerId);
                }
            }
            return ids;
        },

        async getRequest(id) {
            const r = await db.salesRequest.findUnique({ where: { id } });
            if (!r) return null;
            return { id: r.id, requestType: r.requestType, status: r.status, customerId: r.customerId };
        },

        // Moves customers and writes history in the same transaction.
        // `override` is the ONLY way past the database ownership trigger.
        async moveCustomers(moves, { override = null, actorId = null, trigger, isManual = false, details = {} }) {
            await db.$queryRaw`SELECT set_config('app.alloc_override', ${override || ""}, true)`;

            const docs = await db.customer.findMany({
                where: { id: { in: moves.map((m) => m.customerId) } },
                select: { id: true, details: true }
            });
            const docById = new Map(docs.map((d) => [d.id, d.details]));
            const now = new Date();
            const iso = now.toISOString();

            for (const m of moves) {
                const base = docById.get(m.customerId);
                const doc = {
                    ...(base && typeof base === "object" ? base : {}),
                    assignedTo: m.to,
                    allocatedAt: iso,
                    transferredFrom: null,
                    leaveHold: false
                };
                // Optimistic guard: only move the customer if it is still where we planned from.
                const res = await db.customer.updateMany({
                    where: { id: m.customerId, assignedToId: m.from },
                    data: { assignedToId: m.to, details: doc }
                });
                if (res.count !== 1) {
                    const err = new Error(`Customer ${m.customerId} changed during allocation; please retry.`);
                    err.code = "CONCURRENT_CHANGE";
                    throw err;
                }
            }

            await db.$queryRaw`SELECT set_config('app.alloc_override', '', true)`;

            await this.writeHistory(
                moves.map((m) => ({ ...m, reason: m.reason, trigger, isManual, actorId, details })),
                iso
            );
        },

        async writeHistory(rows, iso = new Date().toISOString()) {
            if (!rows.length) return;
            await db.allocation.createMany({
                data: rows.map((r) => ({
                    id: crypto.randomUUID(),
                    customerId: r.customerId,
                    previousAssigneeId: r.from ?? null,
                    assignedToId: r.to ?? null,
                    reason: r.reason ?? null,
                    trigger: r.trigger ?? null,
                    isManual: Boolean(r.isManual),
                    changedById: r.actorId ?? null,
                    createdAt: new Date(iso),
                    // same shape the existing frontend allocation log uses
                    details: {
                        customerId: r.customerId,
                        from: r.from ?? null,
                        to: r.to ?? null,
                        reason: r.reason ?? null,
                        at: iso,
                        trigger: r.trigger ?? null,
                        by: r.actorId ?? null,
                        ...(r.details || {})
                    }
                }))
            });
        },

        async setLock(ids, locked, { actorId, reason, now }) {
            await db.customer.updateMany({
                where: { id: { in: ids } },
                data: locked
                    ? { isLocked: true, lockedById: actorId, lockedAt: now, lockReason: reason }
                    : { isLocked: false, lockedById: null, lockedAt: null, lockReason: null }
            });
        },

        async writeActivity({ userId, action, entityType, entityId, details }) {
            await db.activityLog.create({ data: { userId, action, entityType, entityId, details } });
        }
    });

    return {
        transaction: (fn) =>
            prisma.$transaction((db) => fn(build(db)), { timeout: 60000, maxWait: 15000 }),

        async getHistory({ limit = 100, offset = 0, customerId } = {}) {
            const take = Math.min(Math.max(Number(limit) || 100, 1), 500);
            const skip = Math.max(Number(offset) || 0, 0);
            const where = customerId ? { customerId: String(customerId) } : {};
            const [total, rows, users] = await Promise.all([
                prisma.allocation.count({ where }),
                prisma.allocation.findMany({
                    where, take, skip,
                    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                    include: { customer: { select: { name: true } } }
                }),
                prisma.user.findMany({ select: { id: true, name: true } })
            ]);
            const name = Object.fromEntries(users.map((u) => [u.id, u.name]));
            return {
                total,
                items: rows.map((r) => {
                    const d = r.details && typeof r.details === "object" ? r.details : {};
                    const changedById = r.changedById ?? d.by ?? null;
                    return {
                        id: r.id,
                        customerId: r.customerId,
                        customerName: r.customer?.name || null,
                        from: r.previousAssigneeId,
                        to: r.assignedToId,
                        fromName: name[r.previousAssigneeId] || null,
                        toName: name[r.assignedToId] || null,
                        reason: r.reason,
                        trigger: r.trigger ?? d.trigger ?? null,
                        isManual: r.isManual,
                        changedById,
                        changedByName: name[changedById] || null,
                        locked: typeof d.locked === "boolean" ? d.locked : null,
                        at: r.createdAt
                    };
                })
            };
        }
    };
}

module.exports = { makeRepo };