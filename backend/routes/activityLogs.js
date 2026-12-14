const { crudRouter, str } = require("../utils/crud");

module.exports = crudRouter({
    model: "activityLog",
    operations: ["list", "create"],
    filter: (req) => (req.user.role === "Sales" ? { userId: req.user.id } : {}),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    toDb: (d, key, ctx, req) =>
        d.action
            ? {
                  userId: req.user.id,
                  action: String(d.action),
                  entityType: str(d.entityType),
                  entityId: str(d.entityId),
                  details: d.details ?? undefined
              }
            : null
});