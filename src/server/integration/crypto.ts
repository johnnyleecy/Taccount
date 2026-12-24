/**
 * 整合 API 密碼學工具
 *
 * 請求簽章（claudecode_account → TAccount_J）：
 *   x-signature = HMAC-SHA256(secret, "<timestamp>\n<METHOD>\n<pathname>\n<sha256hex(rawBody)>")
 *
 * 出站 webhook 簽章（TAccount_J → claudecode_account）：
 *   x-taccount-signature = HMAC-SHA256(secret, "<timestamp>.<rawBody>")
 *
 * Secret 儲存：
 *   - secretHash = SHA-256(secret)：認證時 timing-safe 比對
 *   - secretEnc  = AES-256-GCM 密文：出站 webhook 簽署時解密使用
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function generateKeyId(): string {
  return `tacc_${randomBytes(12).toString("hex")}`;
}

/** 32 bytes random，base64url（不含 "."，可安全放進 Bearer <keyId>.<secret>） */
export function generateSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSecret(secret: string): string {
  return sha256Hex(secret);
}

export function secretMatches(secret: string, secretHash: string): boolean {
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(secretHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** AES-256-GCM 金鑰：優先 INTEGRATION_ENC_KEY，否則由 MFA_ENC_KEY / AUTH_SECRET 派生 */
function encryptionKey(): Buffer {
  const material =
    process.env.INTEGRATION_ENC_KEY ?? process.env.MFA_ENC_KEY ?? process.env.AUTH_SECRET;
  if (!material) {
    throw new Error("缺少 INTEGRATION_ENC_KEY / MFA_ENC_KEY / AUTH_SECRET 環境變數");
  }
  return createHash("sha256").update(`taccounts-integration-v1:${material}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ct.toString("base64"),
  ].join(":");
}

export function decryptSecret(blob: string): string {
  const [v, ivB64, tagB64, ctB64] = blob.split(":");
  if (v !== "v1" || !ivB64 || !tagB64 || !ctB64) {
    throw new Error("整合 secret 密文格式錯誤");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function signingPayload(parts: {
  timestamp: string;
  method: string;
  path: string;
  bodyHash: string;
}): string {
  return [parts.timestamp, parts.method.toUpperCase(), parts.path, parts.bodyHash].join("\n");
}

export function signRequest(
  secret: string,
  parts: { timestamp: string; method: string; path: string; bodyHash: string },
): string {
  return createHmac("sha256", secret).update(signingPayload(parts)).digest("hex");
}

export function verifyRequestSignature(input: {
  secret: string;
  timestamp: string;
  method: string;
  path: string;
  bodyHash: string;
  signature: string;
}): boolean {
  const sig = input.signature.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(sig)) return false;
  const expected = signRequest(input.secret, input);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(sig, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signWebhook(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}
