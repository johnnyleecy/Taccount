/**
 * 外部整合 API catch-all（/api/integration/v1/*）
 * 認證：Authorization: Bearer <keyId>.<secret> + x-timestamp / x-signature（HMAC-SHA256）
 * 詳細協議見 src/server/integration/*。
 */
import { connection, NextResponse, type NextRequest } from "next/server";
import { authenticateIntegrationRequest } from "@/server/integration/auth";
import { IntegrationError } from "@/server/integration/errors";
import { dispatch } from "@/server/integration/router";

// cacheComponents：整合 API 必須逐請求即時處理（不可 build-time prerender）
export const instant = false;

const DEFAULT_MAX_BODY = 1 * 1024 * 1024; // 1 MB（JSON API）
const DOCUMENT_MAX_BODY = 25 * 1024 * 1024; // 25 MB（文件上載 multipart）

const NO_STORE = { "cache-control": "no-store" };

type RouteCtx = { params: Promise<{ path?: string[] }> };

async function handle(req: NextRequest, routeCtx: RouteCtx): Promise<Response> {
  await connection();
  try {
    const { path } = await routeCtx.params;
    const segments = path ?? [];

    const maxBody = segments[0] === "documents" ? DOCUMENT_MAX_BODY : DEFAULT_MAX_BODY;
    const contentLength = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > maxBody) {
      throw new IntegrationError(413, "PAYLOAD_TOO_LARGE", "請求 body 過大");
    }

    let rawBody = Buffer.alloc(0);
    if (req.method !== "GET" && req.method !== "HEAD") {
      // 先讀原始 bytes：簽章涵蓋 raw body（唔可以讀完再 stringify）
      rawBody = Buffer.from(await req.arrayBuffer());
      if (rawBody.length > maxBody) {
        throw new IntegrationError(413, "PAYLOAD_TOO_LARGE", "請求 body 過大");
      }
    }

    const ctx = await authenticateIntegrationRequest(req, rawBody);
    const url = new URL(req.url);
    const result = await dispatch(
      ctx,
      req.method,
      segments,
      url,
      rawBody,
      req.headers.get("content-type"),
    );
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (e) {
    if (e instanceof IntegrationError) {
      return NextResponse.json(
        {
          error: {
            code: e.code,
            message: e.message,
            ...(e.details !== undefined ? { details: e.details } : {}),
          },
        },
        { status: e.status, headers: NO_STORE },
      );
    }
    console.error("[integration] unhandled error:", e);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "整合 API 內部錯誤" } },
      { status: 500, headers: NO_STORE },
    );
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
export const PATCH = handle;
