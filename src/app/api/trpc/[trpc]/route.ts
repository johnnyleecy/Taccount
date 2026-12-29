import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "@/server/trpc/root";
import { createContext } from "@/server/trpc/context";

// 限制 tRPC request body（防大型 payload / 記憶體 DoS；草稿密文上限已於 schema 再限）
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

function tooLarge() {
  return new Response(
    JSON.stringify({ error: { code: "PAYLOAD_TOO_LARGE", message: "請求內容過大" } }),
    {
      status: 413,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    },
  );
}

async function handler(req: Request) {
  let request = req;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const lenRaw = req.headers.get("content-length");
    const len = lenRaw ? Number(lenRaw) : NaN;
    if (Number.isFinite(len) && len > MAX_BODY_BYTES) return tooLarge();
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length > MAX_BODY_BYTES) return tooLarge();
    request = new Request(req.url, {
      method: req.method,
      headers: req.headers,
      body: buf.length > 0 ? buf : undefined,
    });
  }
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: request,
    router: appRouter,
    createContext,
  });
}

export { handler as GET, handler as POST };
