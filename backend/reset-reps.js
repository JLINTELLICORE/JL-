require("dotenv").config({ quiet: true });
const bcrypt = require("bcryptjs");
const prisma = require("./prismaClient");
(async () => {
  for (const id of ["S003", "S004"]) {
    await prisma.user.update({
      where: { id },
      data: { passwordHash: await bcrypt.hash("Sales@123", 10), isActive: true }
    });
    console.log("Reset", id);
  }
  await prisma.$disconnect();
})();