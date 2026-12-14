const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "pipeline",
    docField: "details",
    operations: ["list", "get", "create", "update", "delete"],
    toDb: (d) => ({
        requestedById: str(d.requestedBy),
        stage: str(d.stage),
        status: str(d.status) || "Pending",
        createdAt: date(d.createdAt)
    })
});