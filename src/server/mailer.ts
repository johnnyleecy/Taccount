/**
 * 郵件寄送（nodemailer）：
 *  - 設定 SMTP_HOST 等環境變數 → 寄真實郵件
 *  - 未設定 → 開發模式：連結印到伺服器 console 並回傳 devLink 供頁面直接顯示
 */
import nodemailer from "nodemailer";

export type SendResult = { sent: boolean; devLink?: string };

/**
 * 站台網址：以「目前請求的 origin」為準（部署後自動是正式域名），
 * APP_URL 僅供需要強制覆寫的情境使用。
 */
export function appUrl(origin: string): string {
  // 優先使用已設定嘅站台網址，避免 Host header poisoning（密碼重設／Stripe redirect）
  const configured =
    process.env.APP_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    process.env.NEXTAUTH_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") {
    throw new Error("缺少 APP_URL / AUTH_URL 環境變數");
  }
  return origin;
}

export async function sendPasswordResetEmail(
  to: string,
  link: string,
): Promise<SendResult> {
  const host = process.env.SMTP_HOST;
  if (!host) {
    // 安全：正式環境唔可以回傳 devLink（等於任何人可以用電郵接管帳號）
    if (process.env.NODE_ENV === "production") {
      throw new Error("正式環境未設定 SMTP_HOST，無法寄出重設密碼電郵");
    }
    console.log(`\n[mailer-dev] 密碼重設連結（${to}）:\n  ${link}\n`);
    return { sent: false, devLink: link };
  }

  const transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_PORT === "465",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });

  await transporter.sendMail({
    from: process.env.MAIL_FROM ?? `"公家 T Account" <no-reply@${host}>`,
    to,
    subject: "公家 T Account 密碼重設",
    text: [
      "我們收到你的密碼重設請求。",
      "",
      `請於 1 小時內點擊以下連結設定新密碼（一次性）：`,
      link,
      "",
      "如果你沒有提出此請求，請忽略這封信，你的密碼不會變更。",
      "",
      "— 公家 T Account",
    ].join("\n"),
  });
  return { sent: true };
}
