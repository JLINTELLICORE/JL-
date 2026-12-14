const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "salesRequest",
    docField: "details",
    operations: ["list", "get", "create", "update", "delete"],
    toDb: (d, key, ctx) => ({
        customerId: ctx.customers.has(str(d.customerId)) ? str(d.customerId) : null,
        requesterId: str(d.salesId),
        requestType: str(d.type),
        description: str(d.reason),
        status: str(d.status) || "Pending",
        createdAt: date(d.createdAt)
    })
});