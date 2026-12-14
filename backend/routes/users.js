const express = require("express");
const bcrypt = require("bcryptjs");
const prisma = require("../prismaClient");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
const ROLES = ["Sales", "Manager", "Admin", "Super Admin"];
const SAFE = {
    id: true, name: true, email: true, role: true,
    isActive: true, createdAt: true, updatedAt: true
};

function fail(res, err) {
    console.error(err);
    if (err.code === "P2002") return res.status(409).json({ message: "Email already exists" });
    if (err.code === "P2003") {
        return res.status(400).json({ message: "User is in use. Deactivate instead (isActive: false)." });
    }
    if (err.code === "P2025") return res.status(404).json({ message: "Not found" });
    res.status(500).json({ message: "Server error" });
}

router.use(authenticate);

router.get("/", authorize("Manager", "Admin", "Super Admin"), async (req, res) => {
    try {
        res.json(await prisma.user.findMany({ select: SAFE, orderBy: { name: "asc" } }));
    } catch (err) { fail(res, err); }
});

router.get("/:id", authorize("Manager", "Admin", "Super Admin"), async (req, res) => {
    try {
        const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: SAFE });
        if (!user) return res.status(404).json({ message: "Not found" });
        res.json(user);
    } catch (err) { fail(res, err); }
});

router.post("/", authorize("Admin", "Super Admin"), async (req, res) => {
    try {
        const { id, name, email, password, role } = req.body || {};

        if (!name || !email || !password || !ROLES.includes(role)) {
            return res.status(400).json({ message: "name, email, password and a valid role are required" });
        }
        if (role === "Super Admin" && req.user.role !== "Super Admin") {
            return res.status(403).json({ message: "Only a Super Admin can create a Super Admin" });
        }

        const user = await prisma.user.create({
            data: {
                id: id ? String(id) : undefined,
                name,
                email: String(email).trim().toLowerCase(),
                passwordHash: await bcrypt.hash(String(password), 10),
                role
            },
            select: SAFE
        });
        res.status(201).json(user);
    } catch (err) { fail(res, err); }
});

router.put("/:id", authorize("Admin", "Super Admin"), async (req, res) => {
    try {
        const existing = await prisma.user.findUnique({ where: { id: req.params.id } });
        if (!existing) return res.status(404).json({ message: "Not found" });

        const { name, email, password, role, isActive } = req.body || {};

        if (
            (existing.role === "Super Admin" || role === "Super Admin") &&
            req.user.role !== "Super Admin"
        ) {
            return res.status(403).json({ message: "Only a Super Admin can change Super Admin access" });
        }
        if (role !== undefined && !ROLES.includes(role)) {
            return res.status(400).json({ message: "Invalid role" });
        }

        const data = {};
        if (name !== undefined) data.name = name;
        if (email !== undefined) data.email = String(email).trim().toLowerCase();
        if (role !== undefined) data.role = role;
        if (isActive !== undefined) data.isActive = Boolean(isActive);
        if (password) data.passwordHash = await bcrypt.hash(String(password), 10);

        res.json(await prisma.user.update({ where: { id: existing.id }, data, select: SAFE }));
    } catch (err) { fail(res, err); }
});

router.delete("/:id", authorize("Admin", "Super Admin"), async (req, res) => {
    try {
        if (req.params.id === req.user.id) {
            return res.status(400).json({ message: "You cannot delete your own account" });
        }
        await prisma.user.delete({ where: { id: req.params.id } });
        res.json({ message: "Deleted" });
    } catch (err) { fail(res, err); }
});

module.exports = router;