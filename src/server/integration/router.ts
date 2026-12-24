/**
 * 整合 API 路由表（method + path → service）
 * 由 src/app/api/integration/v1/[...path]/route.ts catch-all 呼叫。
 */
import type { IntegrationContext } from "@/server/integration/auth";
import { IntegrationError } from "@/server/integration/errors";
import * as svc from "@/server/integration/service";

export type RouteResult = { status: number; body: unknown };

export async function dispatch(
  ctx: IntegrationContext,
  method: string,
  segments: string[],
  url: URL,
  rawBody: Buffer,
  contentType: string | null,
): Promise<RouteResult> {
  const path = segments.join("/");

  // 批核動作：POST /approvals/:id/approve | /approvals/:id/reject
  if (method === "POST" && segments.length === 3 && segments[0] === "approvals") {
    if (segments[2] === "approve") return svc.approveApproval(ctx, segments[1], rawBody);
    if (segments[2] === "reject") return svc.rejectApproval(ctx, segments[1], rawBody);
  }

  const q = url.searchParams;
  switch (`${method} ${path}`) {
    case "GET company":
      return svc.getCompany(ctx);
    case "PUT company":
      return svc.putCompany(ctx, rawBody);
    case "GET company/status":
      return svc.getCompanyStatus(ctx);
    case "GET accounts":
      return svc.listAccounts(ctx);
    case "GET account-mappings":
      return svc.listAccountMappings(ctx, q.get("sourceSystem"));
    case "PUT account-mappings":
      return svc.putAccountMappings(ctx, rawBody);
    case "POST parties":
      return svc.upsertParty(ctx, rawBody);
    case "POST journal/entries":
      return svc.importJournal(ctx, rawBody);
    case "GET journal/entries":
      return svc.listJournalEntries(ctx, q.get("sourceNumber"));
    case "POST journal/entries/void":
      return svc.voidJournal(ctx, rawBody);
    case "POST documents":
      return svc.uploadDocument(ctx, rawBody, contentType);
    case "GET documents":
      return svc.listDocuments(ctx, q);
    case "POST events/flush":
      return svc.flushIntegrationEvents(ctx);
    case "GET periods":
      return svc.listPeriods(ctx);
    case "POST periods":
      return svc.lockPeriod(ctx, rawBody);
    case "DELETE periods":
      return svc.unlockPeriod(ctx, rawBody);
    case "GET approvals":
      return svc.listApprovals(ctx, q.get("status"));
    default:
      throw new IntegrationError(
        404,
        "NOT_FOUND",
        `未知的整合 API 端點：${method} /api/integration/v1/${path}`,
      );
  }
}
