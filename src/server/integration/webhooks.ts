/**
 * 出站 webhook（TAccount_J → claudecode_account）
 *  - 事件落庫（integration_events）後即時嘗試推送；失敗保留為 FAILED
 *  - POST <webhookUrl>，body = { id, type, entity?, entityId?, companyId, createdAt, data }
 *  - Header：x-taccount-timestamp（Unix 秒）、x-taccount-signature
 *           = HMAC-SHA256(secret, "<timestamp>.<rawBody>")
 *  - POST /events/flush 可重試所有 PENDING / FAILED 事件
 */
import type { IntegrationClient, IntegrationEvent } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { decryptSecret, signWebhook } from "@/server/integration/crypto";
import type { IntegrationContext } from "@/server/integration/auth";
import { validateWebhookUrl } from "@/server/security";

const DELIVERY_TIMEOUT_MS = 8_000;

type DeliveryOutcome = "delivered" | "failed" | "skipped";

type ClientSecrets = Pick<IntegrationClient, "id" | "webhookUrl" | "secretEnc">;

function eventBody(row: IntegrationEvent): Record<string, unknown> {
  return {
    id: row.id,
    type: row.type,
    ...(row.entity ? { entity: row.entity } : {}),
    ...(row.entityId ? { entityId: row.entityId } : {}),
    companyId: row.companyId,
    createdAt: row.createdAt.toISOString(),
    data: row.payload,
  };
}

async function updateEvent(
  id: string,
  patch: {
    status: "PENDING" | "DELIVERED" | "FAILED" | "SKIPPED";
    attempts: number;
    lastError: string | null;
    deliveredAt?: Date | null;
  },
): Promise<void> {
  await prisma.integrationEvent.update({
    where: { id },
    data: {
      status: patch.status,
      attempts: patch.attempts,
      lastError: patch.lastError,
      ...(patch.deliveredAt !== undefined ? { deliveredAt: patch.deliveredAt } : {}),
    },
  });
}

async function deliverRow(
  client: ClientSecrets,
  row: IntegrationEvent,
): Promise<DeliveryOutcome> {
  const attempts = row.attempts + 1;
  if (!client.webhookUrl) {
    await updateEvent(row.id, {
      status: "SKIPPED",
      attempts,
      lastError: "webhook URL 未設定",
    });
    return "skipped";
  }
  const body = JSON.stringify(eventBody(row));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signWebhook(decryptSecret(client.secretEnc), timestamp, body);
  try {
    // SSRF 防護：只准 http/https、阻擋內網／metadata（DNS 重新解析檢查）
    const safeUrl = await validateWebhookUrl(client.webhookUrl);
    const res = await fetch(safeUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-taccount-timestamp": timestamp,
        "x-taccount-signature": signature,
      },
      body,
      // 唔跟隨 redirect，避免 302 跳去內網
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    if (res.ok) {
      await updateEvent(row.id, {
        status: "DELIVERED",
        attempts,
        lastError: null,
        deliveredAt: new Date(),
      });
      return "delivered";
    }
    await res.body?.cancel().catch(() => {});
    await updateEvent(row.id, {
      status: "FAILED",
      attempts,
      lastError: `HTTP ${res.status}`,
    });
    return "failed";
  } catch (e) {
    await updateEvent(row.id, {
      status: "FAILED",
      attempts,
      lastError: e instanceof Error ? e.message : String(e),
    });
    return "failed";
  }
}

/** 建立事件並即時嘗試推送（fire-and-check；失敗唔會拋錯，留待 flush 重試） */
export async function emitEvent(
  ctx: Pick<IntegrationContext, "client" | "company">,
  type: string,
  input: { data?: Record<string, unknown>; entity?: string; entityId?: string } = {},
): Promise<IntegrationEvent> {
  const row = await prisma.integrationEvent.create({
    data: {
      companyId: ctx.company.id,
      clientId: ctx.client.id,
      type,
      entity: input.entity ?? null,
      entityId: input.entityId ?? null,
      payload: (input.data ?? {}) as object,
    },
  });
  if (!ctx.client.webhookUrl) return row;
  try {
    await deliverRow(
      { id: ctx.client.id, webhookUrl: ctx.client.webhookUrl, secretEnc: ctx.client.secretEnc },
      row,
    );
  } catch (e) {
    console.error("[integration] webhook immediate delivery failed:", e);
  }
  return row;
}

export async function flushEvents(ctx: Pick<IntegrationContext, "client" | "company">): Promise<{
  ok: true;
  attempted: number;
  delivered: number;
  failed: number;
  skipped: number;
}> {
  const rows = await prisma.integrationEvent.findMany({
    where: { clientId: ctx.client.id, status: { in: ["PENDING", "FAILED"] } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const summary = { ok: true as const, attempted: 0, delivered: 0, failed: 0, skipped: 0 };
  for (const row of rows) {
    summary.attempted += 1;
    const outcome = await deliverRow(ctx.client, row);
    summary[outcome] += 1;
  }
  return summary;
}
