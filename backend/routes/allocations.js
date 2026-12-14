const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "allocation",
    docField: "details",
    operations: ["list", "get", "create", "update"],
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    toDb: (d, key, ctx) => {
        const customerId = str(d.customerId);
        if (!customerId || !ctx.customers.has(customerId)) return null;

        return {
            customerId,
            previousAssigneeId: str(d.from ?? d.previousAssigneeId),
            assignedToId: str(d.to ?? d.assignedToId),
            reason: str(d.reason),
            createdAt: date(d.at)
        };
    }
});