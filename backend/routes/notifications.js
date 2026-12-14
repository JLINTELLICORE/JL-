const { crudRouter, str } = require("../utils/crud");

module.exports = crudRouter({
    model: "notification",
    operations: ["list", "get", "create", "update"],
    filter: (req) => ({ userId: req.user.id }),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    toDb: (d, key, ctx, req) => {
        if (!d.title || !d.message) return null;

        return {
            userId: ctx.users.has(str(d.userId)) ? str(d.userId) : req.user.id,
            title: String(d.title),
            message: String(d.message),
            type: str(d.type),
            isRead: Boolean(d.isRead)
        };
    }
});