// Mounted at /api/bank-results. Read only.
// Counts the call results of the team head's customer file (schema "propensity") for the
// Manager dashboard. They are sample results and are never mixed with the calls made in the CRM.
const express = require("express");
const prisma = require("../prismaClient");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();

router.get("/", authenticate, authorize("Manager", "Admin", "Super Admin"), async (req, res) => {
    try {
        const [found] = await prisma.$queryRawUnsafe(
            "SELECT (to_regclass('propensity.v_call_list') IS NOT NULL) AS ok"
        );
        if (!found.ok) return res.json({ available: false });

        const rows = await prisma.$queryRawUnsafe(`
            SELECT product_name AS product, status, count(*)::int AS count
            FROM propensity.v_call_list
            GROUP BY product_name, status
            ORDER BY product_name, status`);
        res.json({ available: true, rows });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Server error" });
    }
});

module.exports = router;