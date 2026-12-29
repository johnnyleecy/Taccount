import { cleanupPW, clearTestRateLimits, loadPrisma, setupPW } from "./db";

async function main() {
  const cmd = process.argv[2];
  const { prisma, bcrypt } = await loadPrisma();
  try {
    if (cmd === "setup") {
      await clearTestRateLimits();
      await setupPW(prisma, bcrypt);
    } else if (cmd === "cleanup") {
      await cleanupPW(prisma);
      await clearTestRateLimits();
    } else {
      throw new Error(`Unknown command: ${cmd}`);
    }
  } finally {
    await prisma.$disconnect?.();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
