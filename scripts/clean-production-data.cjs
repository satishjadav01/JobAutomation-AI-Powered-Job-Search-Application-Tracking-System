const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const users = await tx.user.deleteMany();
      const companies = await tx.company.deleteMany();
      return { users: users.count, companies: companies.count };
    });
    console.log(JSON.stringify(result));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
