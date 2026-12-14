const prisma = require("../prismaClient");
const { crudRouter, str, num } = require("../utils/crud");

module.exports = crudRouter({
    model: "customer",
    docField: "details",
    operations: ["list", "get", "create", "update", "delete"],
    // The allocation service owns "assignedToId". Browser sync can set it on a NEW customer
    // but can never overwrite it later (stale browser data must not undo an allocation).
    updateOmit: ["assignedToId"],
    // Always show the real owner / lock state from the database columns.
    toClient: (row, doc) => ({
        ...doc,
        assignedTo: row.assignedToId,
        isLocked: row.isLocked,
        lockReason: row.lockReason,
        lockedBy: row.lockedById,
        lockedAt: row.lockedAt
    }),
    toDb: (d, key, ctx) => ({
        externalId: key,
        name: str(d.name) || "Unnamed",
        email: str(d.email),
        phone: str(d.phone),
        propensityScore: num(d.propensity),
        propensityLevel: str(d.interest),
        interest: str(d.interest),
        preferredCallTime: str(d.preferredTime),
        status: str(d.status) || "New",
        assignedToId: ctx.users.has(str(d.assignedTo)) ? str(d.assignedTo) : null
    }),
    deleteChildren: (id) => [
        prisma.allocation.deleteMany({ where: { customerId: id } }),
        prisma.followUp.deleteMany({ where: { customerId: id } }),
        prisma.callLog.deleteMany({ where: { customerId: id } }),
        prisma.aIHistory.deleteMany({ where: { customerId: id } }),
        prisma.salesRequest.deleteMany({ where: { customerId: id } }),
        prisma.pipeline.deleteMany({ where: { customerId: id } })
    ]
});