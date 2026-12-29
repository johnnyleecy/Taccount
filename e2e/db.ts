/**
 * Playwright 測試專用：建立／清潔獨立嘅 PW 公司同測試用戶。
 * 唔會改動 LAC / DEMO / ADMIN 任何資料。
 */
import { createHash } from "node:crypto";

export const PW_COMPANY_CODE = "PW";
export const PW_PASSWORD = "PwTest12345!";
export const PW_USERS = [
  { email: "pw-owner@test.local", name: "測試老闆", role: "OWNER" },
  { email: "pw-admin@test.local", name: "測試管理員", role: "ADMIN" },
  { email: "pw-accountant@test.local", name: "測試會計", role: "ACCOUNTANT" },
  { email: "pw-viewer@test.local", name: "測試只可睇", role: "VIEWER" },
] as const;

// 測試期間經邀請建立嘅帳號（cleanup 時一併清除）
const PW_EXTRA_EMAILS = ["pw-invitee@test.local", "pw-newbie@test.local"];

const STANDARD_CHART = [
  { code: "1101", name: "現金", type: "ASSET", normal: "DEBIT" },
  { code: "1102", name: "銀行存款", type: "ASSET", normal: "DEBIT" },
  { code: "1120", name: "應收帳款", type: "ASSET", normal: "DEBIT" },
  { code: "1130", name: "存貨", type: "ASSET", normal: "DEBIT" },
  { code: "1201", name: "設備", type: "ASSET", normal: "DEBIT" },
  { code: "1202", name: "累計折舊", type: "ASSET", normal: "CREDIT" },
  { code: "2101", name: "應付帳款", type: "LIABILITY", normal: "CREDIT" },
  { code: "2201", name: "短期借款", type: "LIABILITY", normal: "CREDIT" },
  { code: "2301", name: "應付薪資", type: "LIABILITY", normal: "CREDIT" },
  { code: "3101", name: "股本", type: "EQUITY", normal: "CREDIT" },
  { code: "3201", name: "保留盈餘", type: "EQUITY", normal: "CREDIT" },
  { code: "4101", name: "銷貨收入", type: "REVENUE", normal: "CREDIT" },
  { code: "4201", name: "服務收入", type: "REVENUE", normal: "CREDIT" },
  { code: "5101", name: "銷貨成本", type: "COGS", normal: "DEBIT" },
  { code: "6101", name: "薪資費用", type: "EXPENSE", normal: "DEBIT" },
  { code: "6102", name: "租金費用", type: "EXPENSE", normal: "DEBIT" },
  { code: "6103", name: "水電費用", type: "EXPENSE", normal: "DEBIT" },
  { code: "6104", name: "折舊費用", type: "EXPENSE", normal: "DEBIT" },
  { code: "6201", name: "雜項費用", type: "EXPENSE", normal: "DEBIT" },
] as const;

type PrismaLike = {
  company: any;
  user: any;
  userCompany: any;
  accountChart: any;
  journalLine: any;
  journalEntry: any;
  accountPeriodBalance: any;
  auditLog: any;
  invitation: any;
  encryptedDraft: any;
  $disconnect?: () => Promise<void>;
};

/** 測試專用：清走 Redis 入面嘅速率限制計數，避免連續跑測試時被上一輪嘅 5/15min 限流影響。
 *  只清 `rl:*` key，唔會改任何 production 安全設定。Redis 唔存在時忽略。 */
export async function clearTestRateLimits(): Promise<void> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return;
  try {
    const { default: Redis } = await import("ioredis");
    const redis = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1500,
      retryStrategy: () => null,
    });
    redis.on("error", () => {});
    await redis.connect();
    const keys = await redis.keys("rl:*");
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit().catch(() => {});
  } catch {
    // Redis 未啟動：測試沿用記憶體 fallback；唔影響主流程
  }
}

export async function loadPrisma(): Promise<{ prisma: PrismaLike; bcrypt: any }> {
  try {
    process.loadEnvFile?.(".env");
  } catch {
    // .env 可能已載入
  }
  const bcrypt = await import("bcryptjs");
  const { PrismaClient } = await import("../src/generated/prisma/client");
  return { prisma: new PrismaClient() as unknown as PrismaLike, bcrypt };
}

export async function cleanupPW(prisma: PrismaLike): Promise<void> {
  const company = await prisma.company.findUnique({ where: { code: PW_COMPANY_CODE } });
  const testEmails = [...PW_USERS.map((u) => u.email), ...PW_EXTRA_EMAILS];
  const users = await prisma.user.findMany({
    where: { email: { in: testEmails } },
    select: { id: true },
  });

  if (company) {
    await prisma.journalLine.deleteMany({ where: { companyId: company.id } });
    await prisma.journalEntry.deleteMany({ where: { companyId: company.id } });
    await prisma.accountPeriodBalance.deleteMany({ where: { companyId: company.id } });
    await prisma.auditLog.deleteMany({ where: { companyId: company.id } });
    await prisma.invitation.deleteMany({ where: { companyId: company.id } });
    await prisma.encryptedDraft.deleteMany({ where: { companyId: company.id } });
    await prisma.accountChart.deleteMany({ where: { companyId: company.id } });
    await prisma.userCompany.deleteMany({ where: { companyId: company.id } });
    await prisma.company.delete({ where: { id: company.id } });
  }

  if (users.length > 0) {
    await prisma.encryptedDraft.deleteMany({
      where: { userId: { in: users.map((u: { id: string }) => u.id) } },
    });
    await prisma.auditLog.deleteMany({
      where: { userId: { in: users.map((u: { id: string }) => u.id) } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: users.map((u: { id: string }) => u.id) } },
    });
  }
}

export async function setupPW(prisma: PrismaLike, bcrypt: any): Promise<void> {
  await cleanupPW(prisma);

  let company = await prisma.company.create({
    data: {
      name: "Playwright 測試公司",
      code: PW_COMPANY_CODE,
      genesisHash: "pending",
      subscriptionStatus: "ACTIVE",
    },
  });
  const genesis = createHash("sha256").update(`GENESIS:${company.id}`).digest("hex");
  company = await prisma.company.update({
    where: { id: company.id },
    data: { genesisHash: genesis },
  });
  await prisma.accountChart.createMany({
    data: STANDARD_CHART.map((a) => ({ companyId: company.id, ...a })),
  });

  const passwordHash = await bcrypt.hash(PW_PASSWORD, 12);
  for (const u of PW_USERS) {
    const user = await prisma.user.create({
      data: {
        email: u.email,
        name: u.name,
        passwordHash,
        emailVerified: new Date(),
      },
    });
    await prisma.userCompany.create({
      data: { userId: user.id, companyId: company.id, role: u.role },
    });
  }
}
