const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../prismaClient");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

router.post("/login", async (req, res) => {
    try {
       const { email, password } = req.body || {};

if (!email || !password) {
    return res.status(400).json({
        success: false,
        message: "Email and password are required"
    });
}

        const user = await prisma.user.findUnique({
            where: { email: String(email).trim().toLowerCase() }
        });

        const valid =
            user &&
            user.isActive &&
            
            (await bcrypt.compare(password, user.passwordHash));

        if (!valid) {
            return res.status(401).json({ success: false, message: "Invalid login credentials" });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: "8h" }
        );

        res.json({ success: true, token, user: publicUser(user) });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ success: false, message: "Login failed" });
    }
});

router.get("/me", authenticate, async (req, res) => {
    try {
        const user = await prisma.user.findUnique({ where: { id: req.user.id } });

        if (!user || !user.isActive) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        res.json(publicUser(user));
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

module.exports = router;