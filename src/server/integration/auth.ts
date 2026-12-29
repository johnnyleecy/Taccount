/**
 * 整合 API 認證（每個 request）：
 *   Authorization: Bearer <keyId>.<secret>
 *   x-timestamp: Unix 秒（±300 秒內有效，防重放）
 *   x-signature: HMAC-SHA256(secret, "<timestamp>\n<METHOD>\n<path+query>\n<sha256hex(rawBody)>")
 *   x-external-actor（可選）：操作者標籤（例如 WhatsApp 號碼）
 * 驗證失敗一律 401/403，唔會透露 keyId 是否存在。
 */
import type { NextRequest } from "next/server";
import type { Company, IntegrationClient } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { IntegrationError } from "@/server/integration/errors";
import { getClientIpFromHeaders } from "@/server/security";
import {
  decryptSecret,
  secretMatches,
  sha256Hex,
  verifyRequestSignature,
} from "@/server/integration/crypto";

export const MAX_TIMESTAMP_SKEW_SECONDS = 300;

export type IntegrationContext = {
  client: IntegrationClient;
  company: Company;
  /** 解密後的 shared secret（出站 webhook 簽署用） */
  secret: string;
  actor: string | null;
  ip: string | null;
};

export async function authenticateIntegrationRequest(
  req: NextRequest,
  rawBody: Buffer,
): Promise<IntegrationContext> {
  const authHeader = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!m) {
    throw new IntegrationError(401, "UNAUTHORIZED", "缺少 Authorization: Bearer <keyId>.<secret>");
  }
  const token = m[1].trim();
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) {
    throw new IntegrationError(401, "UNAUTHORIZED", "Authorization 格式錯誤");
  }
  const keyId = token.slice(0, dot);
  const secret = token.slice(dot + 1);

  const client = await prisma.integrationClient.findUnique({
    where: { keyId },
    include: { company: true },
  });
  if (!client || !secretMatches(secret, client.secretHash)) {
    throw new IntegrationError(401, "INVALID_CREDENTIALS", "API 憑證無效");
  }
  if (!client.enabled) {
    throw new IntegrationError(403, "CLIENT_DISABLED", "整合 client 已停用");
  }

  const timestamp = req.headers.get("x-timestamp");
  const signature = req.headers.get("x-signature");
  if (!timestamp || !signature) {
    throw new IntegrationError(401, "MISSING_SIGNATURE", "缺少 x-timestamp 或 x-signature");
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    throw new IntegrationError(401, "INVALID_TIMESTAMP", "x-timestamp 無效");
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - ts) > MAX_TIMESTAMP_SKEW_SECONDS) {
    throw new IntegrationError(401, "TIMESTAMP_SKEW", "x-timestamp 已過期（時差超過 300 秒）");
  }

  // 簽章涵蓋 pathname + query string（同 claudecode client 的 pathname）
  const url = new URL(req.url);
  const signingPath = `${url.pathname}${url.search}`;
  const storedSecret = decryptSecret(client.secretEnc);
  const valid = verifyRequestSignature({
    secret: storedSecret,
    timestamp,
    method: req.method,
    path: signingPath,
    bodyHash: sha256Hex(rawBody),
    signature,
  });
  if (!valid) {
    throw new IntegrationError(401, "INVALID_SIGNATURE", "簽章驗證失敗");
  }

  // 記錄最後使用時間（非關鍵，失敗不影響請求）
  prisma.integrationClient
    .update({ where: { id: client.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  const { company, ...clientRow } = client;
  return {
    client: clientRow,
    company,
    secret: storedSecret,
    actor: req.headers.get("x-external-actor")?.slice(0, 200) ?? null,
    ip: getClientIpFromHeaders(req.headers),
  };
}
