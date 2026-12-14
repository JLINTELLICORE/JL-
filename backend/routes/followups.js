const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "followUp",
    docField: "details",
    operations: ["list", "get", "create", "update", "delete"],
    toDb: (d, key, ctx) => {
        const customerId = str(d.customerId);
        if (!customerId || !ctx.customers.has(customerId)) return null;

        return {
            customerId,
            assignedToId: ctx.users.has(str(d.salesId)) ? str(d.salesId) : null,
            scheduledAt: date(d.dueAt || d.createdAt),
            status: str(d.status) || "Pending",
            notes: str(d.reason),
            rescheduleCount: Number(d.customerRescheduleCount) || 0,
            createdAt: date(d.createdAt)
        };
    }
});