/**
 * 建立／輪替 TAccount_J 整合 API client 憑證（第 2 步）
 *
 * 用法：
 *   npx tsx --env-file=.env scripts/create-integration-client.ts --company LAC \
 *     [--external-code LAC] [--name "WhatsApp bridge"] \
 *     [--webhook-url http://localhost:8790/webhooks/flowauto] \
 *     [--require-approval] [--user admin@example.com] [--rotate] [--json]
 *
 * 輸出 keyId（tacc_...）與 secret（只顯示一次；DB 只存 SHA-256 與 AES-GCM 密文）。
 * 之後喺 claudecode_account 執行：
 *   ./bin/acc 同步 設定 --company LAC --url http://localhost:3001 \
 *     --key-id <keyId> --secret <secret> --external-code LAC --fetch
 */
import { randomUUID } from "node:crypto";

// tsx 唔會自動讀 .env；先載入環境變數，再動態 import Prisma（datasource 需要 DATABASE_URL）
function loadEnv(): void {
  try {
    process.loadEnvFile?.(".env");
  } catch {
    // 已經用 --env-file 載入或冇 .env：交由 Prisma 自己報錯
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i !== -1 && i + 1 < process.argv.length && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  const pref = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(pref));
  return hit ? hit.slice(pref.length) : undefined;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const USAGE = `用法：
  npx tsx --env-file=.env scripts/create-integration-client.ts --company <CODE> [選項]

選項：
  --company <code>           必填。TAccount_J 公司代碼（companies.code，例如 LAC）
  --external-code <code>     claudecode 公司代碼（預設同 --company）
  --name <label>             client 名稱（例如 "WhatsApp bridge"）
  --webhook-url <url>        出站事件推送 URL（claudecode: http://localhost:8790/webhooks/flowauto）
  --require-approval         分錄先入待批核，批核後才入 hash 鏈
  --user <email>             記錄為建立者／入帳操作者（預設公司 OWNER/ADMIN）
  --rotate                   唔新增 client，改為輪替公司現有 client 的 secret
  --json                     以 JSON 輸出（方便 script 取憑證）`;

async function main(): Promise<void> {
  loadEnv();

  const companyCode = arg("company")?.trim();
  if (!companyCode) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const { prisma } = await import("../src/server/db");
  const { encryptSecret, generateKeyId, generateSecret, hashSecret } = await import(
    "../src/server/integration/crypto"
  );

  try {
    const company =
      (await prisma.company.findUnique({ where: { code: companyCode } })) ??
      (await prisma.company.findFirst({
        where: { code: { equals: companyCode, mode: "insensitive" } },
      }));
    if (!company) {
      throw new Error(`找不到公司代碼 "${companyCode}"（請先建立公司或跑 /setup）`);
    }

    // 決定建立者／入帳操作者（postEntry 需要 users.id）
    let creatorId: string;
    const userEmail = arg("user")?.trim().toLowerCase();
    if (userEmail) {
      const user = await prisma.user.findUnique({ where: { email: userEmail } });
      if (!user) throw new Error(`找不到使用者 ${userEmail}`);
      const membership = await prisma.userCompany.findUnique({
        where: { userId_companyId: { userId: user.id, companyId: company.id } },
      });
      if (!membership) throw new Error(`使用者 ${userEmail} 唔係公司 ${company.code} 成員`);
      creatorId = user.id;
    } else {
      const membership =
        (await prisma.userCompany.findFirst({
          where: { companyId: company.id, role: { in: ["OWNER", "ADMIN"] } },
          orderBy: { id: "asc" },
        })) ??
        (await prisma.userCompany.findFirst({
          where: { companyId: company.id },
          orderBy: { id: "asc" },
        }));
      if (!membership) {
        throw new Error(
          `公司 ${company.code} 尚未有任何成員；請先用 /setup 建立管理員或用 --user 指定`,
        );
      }
      creatorId = membership.userId;
    }

    const secret = generateSecret();
    const rotate = flag("rotate");
    let client;

    if (rotate) {
      const existing = await prisma.integrationClient.findFirst({
        where: { companyId: company.id },
        orderBy: { createdAt: "asc" },
      });
      if (!existing) throw new Error(`公司 ${company.code} 未有 integration client 可供輪替`);
      client = await prisma.integrationClient.update({
        where: { id: existing.id },
        data: {
          secretHash: hashSecret(secret),
          secretEnc: encryptSecret(secret),
          ...(arg("external-code") ? { externalCompanyCode: arg("external-code")!.trim() } : {}),
          ...(arg("name") ? { name: arg("name")!.trim() } : {}),
          ...(arg("webhook-url") !== undefined
            ? { webhookUrl: arg("webhook-url")?.trim() || null }
            : {}),
          ...(flag("require-approval") ? { requireApproval: true } : {}),
        },
      });
    } else {
      const keyId = generateKeyId();
      client = await prisma.integrationClient.create({
        data: {
          companyId: company.id,
          name: arg("name")?.trim() ?? null,
          keyId,
          secretHash: hashSecret(secret),
          secretEnc: encryptSecret(secret),
          externalCompanyCode: arg("external-code")?.trim() ?? company.code,
          webhookUrl: arg("webhook-url")?.trim() || null,
          requireApproval: flag("require-approval"),
          createdById: creatorId,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        companyId: company.id,
        userId: creatorId,
        action: rotate ? "INTEGRATION_CLIENT_ROTATE" : "INTEGRATION_CLIENT_CREATE",
        entity: "IntegrationClient",
        entityId: client.id,
        details: {
          correlationId: randomUUID(),
          keyId: client.keyId,
          name: client.name,
          externalCompanyCode: client.externalCompanyCode,
          webhookUrl: client.webhookUrl,
          requireApproval: client.requireApproval,
        },
      },
    });

    if (flag("json")) {
      console.log(
        JSON.stringify(
          {
            client: {
              id: client.id,
              companyId: client.companyId,
              companyCode: company.code,
              name: client.name,
              keyId: client.keyId,
              externalCompanyCode: client.externalCompanyCode,
              webhookUrl: client.webhookUrl,
              requireApproval: client.requireApproval,
              enabled: client.enabled,
            },
            secret,
            rotated: rotate,
          },
          null,
          2,
        ),
      );
      return;
    }

    console.log(`✅ ${rotate ? "已輪替" : "已建立"} integration client（公司 ${company.code} / ${company.name}）`);
    console.log(`   client id : ${client.id}`);
    console.log(`   keyId     : ${client.keyId}`);
    console.log(`   secret    : ${secret}`);
    console.log("   ⚠️  secret 只會顯示今次，請即刻貼入 claudecode_account（唔好漏出或 commit）");
    console.log(`   external  : ${client.externalCompanyCode ?? "-"}`);
    console.log(`   webhook   : ${client.webhookUrl ?? "-"}`);
    console.log(`   approval  : ${client.requireApproval ? "required" : "off"}`);
    console.log("");
    console.log("下一步（claudecode_account，Node 26）：");
    console.log(
      `  ./bin/acc 同步 設定 --company ${client.externalCompanyCode ?? company.code} --url http://localhost:3001 \\\n    --key-id ${client.keyId} --secret <secret> --external-code ${client.externalCompanyCode ?? company.code} --fetch`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error("❌", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
