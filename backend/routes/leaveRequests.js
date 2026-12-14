const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "leaveRequest",
    operations: ["list", "get", "create", "update"],
    filter: (req) => (req.user.role === "Sales" ? { userId: req.user.id } : {}),
    toDb: (d, key, ctx, req) => {
        if (!d.startDate || !d.endDate) return null;

        return {
            userId:
                req.user.role !== "Sales" && ctx.users.has(str(d.userId))
                    ? str(d.userId)
                    : req.user.id,
            startDate: date(d.startDate),
            endDate: date(d.endDate),
            reason: str(d.reason),
            status: str(d.status) || "Pending",
            managerComment: str(d.managerComment)
        };
    }
});