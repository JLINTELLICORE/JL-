require("dotenv").config({ quiet: true });
const bcrypt = require("bcryptjs");
const prisma = require("../prismaClient");

const users = [
    { id: "S001", name: "Sales Representative 1", email: "sales1@crm.com", password: "Sales@123", role: "Sales" },
    { id: "S002", name: "Sales Representative 2", email: "sales2@crm.com", password: "Sales@123", role: "Sales" },
    { id: "S003", name: "Sales Representative 3", email: "sales3@crm.com", password: "Sales@123", role: "Sales" },
    { id: "S004", name: "Sales Representative 4", email: "sales4@crm.com", password: "Sales@123", role: "Sales" },
    { id: "M001", name: "Sales Manager", email: "manager@crm.com", password: "Manager@123", role: "Manager" },
    { id: "A001", name: "System Admin", email: "admin@crm.com", password: "Admin@123", role: "Admin" },
    { id: "SA001", name: "Super Admin", email: "superadmin@crm.com", password: "Super@123", role: "Super Admin" }
];

async function main() {
    for (const u of users) {
        const passwordHash = await bcrypt.hash(u.password, 10);
        await prisma.user.upsert({
            where: { email: u.email },
            update: {},
            create: { id: u.id, name: u.name, email: u.email, passwordHash, role: u.role }
        });
        console.log("Ready:", u.id, u.email, u.role);
    }
}

main()
    .catch((e) => { console.error(e); process.exit(1); })
    .finally(() => prisma.$disconnect());