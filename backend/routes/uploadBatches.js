const { crudRouter, str, num } = require("../utils/crud");

module.exports = crudRouter({
    model: "uploadBatch",
    docField: "details",
    operations: ["list", "get", "create"],
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    // the per-row results are served by /api/customer-upload/batches/:id, not in the list
    toClient: (row, base) => { const { rows, rowsTruncated, ...rest } = base; return rest; },
    toDb: (d, key, ctx, req) => ({
        fileName: str(d.fileName),
        uploadedById: str(d.uploadedBy) || req.user.id,
        totalRows: num(d.totalRows) || 0,
        addedCount: num(d.addedCount) || 0,
        updatedCount: num(d.updatedCount) || 0,
        skippedCount: num(d.skippedCount) || 0
    })
});