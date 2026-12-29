/**
 * 安全共用工具（OWASP 防護）：
 *  - client IP 正規化
 *  - 同源檢查（CSRF defence-in-depth）
 *  - timing-safe 字串比較
 *  - MFA 設定 token（防止繞過密碼步驟直接 confirmEnable）
 *  - Webhook URL 驗證（防 SSRF：只准 http/https、阻擋內網／metadata IP）
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

/** 正規化 client IP（x-forwarded-for 可能係逗號分隔清單；截斷離譜長度） */
export function getClientIpFromHeaders(headers: { get(name: string): string | null }): string {
  const raw = headers.get("x-forwarded-for") ?? headers.get("x-real-ip") ?? "";
  const first = raw.split(",")[0]?.trim() ?? "";
  if (!first) return "127.0.0.1";
  return first.slice(0, 64);
}

export function getClientIp(req: Request | NextRequest): string {
  return getClientIpFromHeaders(req.headers);
}

/** Content-Length 過大檢查（小型 JSON API 用；chunked 無 header 時交由各 route 欄位驗證） */
export function exceedsBodyLimit(req: Request, maxBytes: number): boolean {
  const raw = req.headers.get("content-length");
  if (!raw) return false;
  const n = Number(raw);
  return !Number.isFinite(n) || n > maxBytes;
}

/** timing-safe 比較（先用 SHA-256 固定長度，唔會洩漏長度） */
export function timingSafeEqualString(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

function normalizeOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * 同源檢查：瀏覽器跨站 POST 會帶 Origin；如果 Origin 存在但唔屬於本站
 * （APP_URL / AUTH_URL / 目前請求 origin）就拒絕。冇 Origin（例如伺服器對伺服器、
 * 舊瀏覽器）時，只睇 Sec-Fetch-Site 有冇明確 cross-site。
 */
export function isSameOriginRequest(req: NextRequest): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return false;

  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (origin === "null") return false;

  const allowed = new Set<string>();
  for (const v of [
    req.nextUrl.origin,
    normalizeOrigin(process.env.APP_URL),
    normalizeOrigin(process.env.AUTH_URL),
    normalizeOrigin(process.env.NEXTAUTH_URL),
  ]) {
    if (v) allowed.add(v);
  }
  return allowed.has(origin);
}

// ---------- MFA 設定 token（10 分鐘有效，綁定 userId + secret） ----------

const MFA_ENROLL_TTL_MS = 10 * 60 * 1000;

function mfaSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("缺少 AUTH_SECRET 環境變數");
  return s;
}

export function createMfaEnrollmentToken(userId: string, secret: string): string {
  const payload = Buffer.from(
    JSON.stringify({ u: userId, s: secret, e: Date.now() + MFA_ENROLL_TTL_MS }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", mfaSecret())
    .update(`mfa-enroll:${payload}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyMfaEnrollmentToken(
  token: string,
  userId: string,
): { secret: string } | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", mfaSecret())
    .update(`mfa-enroll:${payload}`)
    .digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      u?: string;
      s?: string;
      e?: number;
    };
    if (data.u !== userId || typeof data.s !== "string" || typeof data.e !== "number") return null;
    if (Date.now() > data.e) return null;
    return { secret: data.s };
  } catch {
    return null;
  }
}

// ---------- Webhook URL / SSRF 防護 ----------

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

function parseIpv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

function isBlockedIpv4(ip: string): boolean {
  const p = parseIpv4(ip);
  if (!p) return true;
  const [a, b] = p;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && p[2] === 100) return true; // documentation
  if (a === 203 && b === 0 && p[2] === 113) return true; // documentation
  if (a >= 224) return true; // multicast / reserved / broadcast
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    const v4 = lower.slice("::ffff:".length);
    if (isIP(v4) === 4) return isBlockedIpv4(v4);
  }
  const first = lower.split(":")[0] ?? "";
  // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
  if (first.startsWith("fc") || first.startsWith("fd")) return true;
  if (/^fe[89ab]/.test(first)) return true;
  if (first.startsWith("ff")) return true;
  if (lower.startsWith("2001:db8:")) return true; // documentation
  if (lower.startsWith("2001:0:")) return true; // Teredo
  return false;
}

function isBlockedAddress(address: string, allowPrivate: boolean): boolean {
  const ip = address.replace(/^\[|\]$/g, "");
  const v = isIP(ip);
  if (v === 4) {
    // metadata / link-local / unspecified / multicast 永遠阻擋
    const p = parseIpv4(ip);
    if (!p) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 0 || p[0] >= 224) return true;
    return allowPrivate ? false : isBlockedIpv4(ip);
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    if (lower.startsWith("::ffff:")) {
      const v4 = lower.slice("::ffff:".length);
      if (isIP(v4) === 4) {
        const p = parseIpv4(v4);
        if (p && p[0] === 169 && p[1] === 254) return true;
        if (p && (p[0] === 0 || p[0] >= 224)) return true;
        return allowPrivate ? false : isBlockedIpv4(v4);
      }
    }
    if (lower === "::" || lower === "::1" || lower.startsWith("fe80")) return true;
    return allowPrivate ? false : isBlockedIpv6(ip);
  }
  return true;
}

/**
 * 驗證 webhook URL 並回傳正規化 URL。
 * 非 production 或 ALLOW_PRIVATE_WEBHOOKS=true 時容許 localhost／內網（本機 claudecode bridge），
 * 但 cloud metadata / link-local 永遠阻擋。
 */
export async function validateWebhookUrl(raw: string): Promise<string> {
  if (!raw || raw.length > 500) throw new Error("webhook URL 無效");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("webhook URL 格式錯誤");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("webhook URL 只支援 http/https");
  }
  if (url.username || url.password) throw new Error("webhook URL 不可包含帳密");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) throw new Error("webhook URL 缺少主機名稱");

  const allowPrivate =
    process.env.ALLOW_PRIVATE_WEBHOOKS === "true" || process.env.NODE_ENV !== "production";

  const literal = isIP(host);
  if (literal) {
    if (isBlockedAddress(host, allowPrivate)) {
      throw new Error("webhook URL 指向不允許嘅內網／保留地址");
    }
    return url.toString();
  }

  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    if (!allowPrivate) throw new Error("webhook URL 指向不允許嘅內網主機");
    // 非 production 本機測試（例如 claudecode webhook 127.0.0.1/localhost）放行
    return url.toString();
  }

  let resolved: { address: string; family: number }[];
  try {
    resolved = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error("webhook URL 網域無法解析");
  }
  if (resolved.length === 0) throw new Error("webhook URL 網域無法解析");
  for (const r of resolved) {
    if (isBlockedAddress(r.address, allowPrivate)) {
      throw new Error("webhook URL 解析到不允許嘅內網／保留地址");
    }
  }
  return url.toString();
}
