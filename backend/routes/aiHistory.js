const { crudRouter, str, date } = require("../utils/crud");

module.exports = crudRouter({
    model: "aIHistory",
    docField: "result",
    operations: ["list", "get", "create"],
    filter: (req) =>
        req.query.historyType ? { historyType: String(req.query.historyType) } : {},
    orderBy: (req) =>
        req.query.historyType === "intent-verification"
            ? [{ createdAt: "asc" }, { id: "asc" }]
            : [{ createdAt: "desc" }, { id: "desc" }],
    toDb: (d, key, ctx, req) => ({
        customerId: ctx.customers.has(str(d.customerId)) ? str(d.customerId) : null,
        userId: req.user.id,
        historyType: str(req.query.historyType) || "assistant",
        prompt: typeof d.conversation === "string" ? d.conversation : null,
        response: str(d.answer),
        createdAt: date(d.date || d.verifiedAt)
    })
});