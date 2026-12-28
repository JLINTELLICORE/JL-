const prisma = require("../prismaClient");
const { crudRouter, str, num } = require("../utils/crud");
const { toColumns, COMPULSORY_FLAGS, coerceBool } = require("../services/customerDiff");

const FLAG_COLUMNS = { has_credit_card: "hasCreditCard", has_fixed_deposit: "hasFixedDeposit", has_loan: "hasLoan" };

module.exports = crudRouter({
    model: "customer",
    docField: "details",
    operations: ["list", "get", "create", "update", "delete"],
    // Old customers have no value in the compulsory columns, and Prisma stops with an error when it
    // reads an empty compulsory column. So read only what the screens need; name, email, phone and
    // everything else is inside `details`.
    select: {
        id: true, name: true, status: true, details: true, assignedToId: true,
        isLocked: true, lockReason: true, lockedById: true, lockedAt: true
    },
    keepWhenEmpty: ["email", "phone"],
    // Values needed only for a NEW customer.
    createOnly: (d) => {
        const all = toColumns(d, "");
        const extra = Object.fromEntries(
            ["age", "occupationType", "annualIncome", "tenureYears", "creditBureauScore", "avgBalance",
                "fdPageVisits30d", "salaryAccount", "bureauMaxDpd12m"].map((col) => [col, all[col]])
        );
        COMPULSORY_FLAGS.forEach((f) => {
            const r = coerceBool(d[f]);
            extra[FLAG_COLUMNS[f]] = r.state === "ok" ? r.value : null;
        });
        return extra;
    },
    missingForCreate: (row) => ["email", "phone", ...Object.values(FLAG_COLUMNS)].filter((col) => row[col] === null),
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