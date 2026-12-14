const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "callLog",
    docField: "details",
    operations: ["list", "get", "create", "update"],
    orderBy: [{ calledAt: "asc" }, { id: "asc" }],
    toDb: (d, key, ctx, req) => {
        const customerId = str(d.customerId);
        if (!customerId || !ctx.customers.has(customerId)) return null;

        return {
            customerId,
            salesRepId: ctx.users.has(str(d.salesId)) ? str(d.salesId) : req.user.id,
            outcome: str(d.outcome),
            notes: str(d.notes),
            calledAt: date(d.date)
        };
    }
});