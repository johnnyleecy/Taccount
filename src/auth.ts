/**
 * Auth.js v5 完整設定（Node Runtime）— 關閉公開註冊（無 OAuth、無註冊頁面），
 * 僅 Credentials（信箱 + 密碼 + 可選 TOTP MFA），JWT 策略，
 * session 中攜帶 activeCompanyId 與 activeRole 供多租戶隔離。
 */
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/server/db";
import { verifyTotp } from "@/server/totp";
import { decryptMfaSecret } from "@/server/mfa-enc";
import { authConfig } from "@/auth.config";
import { rateLimit, rateLimitReset } from "@/server/rate-limit";
import { getClientIpFromHeaders } from "@/server/security";

export class MfaRequiredError extends CredentialsSignin {
  code = "MFA_REQUIRED";
}
export class InvalidTotpError extends CredentialsSignin {
  code = "INVALID_TOTP";
}
export class InvalidCredentialsError extends CredentialsSignin {
  code = "INVALID_CREDENTIALS";
}
export class AccountFrozenError extends CredentialsSignin {
  code = "ACCOUNT_FROZEN";
}
export class SubscriptionInactiveError extends CredentialsSignin {
  code = "SUBSCRIPTION_INACTIVE";
}

const MAX_ATTEMPTS = 5;
const WINDOW_SEC = 15 * 60;

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email" },
        password: { label: "密碼", type: "password" },
        totp: { label: "MFA 驗證碼" },
      },
      authorize: async (creds, request) => {
        const email = String(creds?.email ?? "").toLowerCase().trim().slice(0, 254);
        const password = String(creds?.password ?? "");
        const totpCode = String(creds?.totp ?? "").trim().slice(0, 12);
        if (!email || !password) throw new InvalidCredentialsError();
        // bcrypt 只處理前 72 bytes；拒絕過長密碼避免截斷碰撞
        if (Buffer.byteLength(password, "utf8") > 72) throw new InvalidCredentialsError();

        // 速率限制（Redis 分散式／記憶體 fallback）：
        //  - 同信箱 15 分鐘最多 5 次失敗
        //  - 同 IP 15 分鐘最多 30 次失敗（防 credential stuffing）
        const emailKey = `login:${email}`;
        const ipKey = `login-ip:${getClientIpFromHeaders(request.headers)}`;
        const [emailLimit, ipLimit] = await Promise.all([
          rateLimit(emailKey, MAX_ATTEMPTS, WINDOW_SEC),
          rateLimit(ipKey, 30, WINDOW_SEC),
        ]);
        if (!emailLimit.ok || !ipLimit.ok) throw new InvalidCredentialsError();

        const user = await prisma.user.findUnique({
          where: { email },
          include: {
            companies: {
              orderBy: { company: { createdAt: "asc" } },
              select: {
                companyId: true,
                role: true,
                company: { select: { subscriptionStatus: true } },
              },
            },
          },
        });
        if (!user || !user.passwordHash) {
          // 無此使用者也做一次 bcrypt，防時序側信道
          await bcrypt.compare(password, "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6u0Vz7B7zFTwPvA9ZkQ9m1Y2e0a0x0e");
          throw new InvalidCredentialsError();
        }

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) {
          throw new InvalidCredentialsError();
        }

        // 帳號凍結（admin 手動凍結）：密碼正確才揭露，避免帳號狀態洩漏
        if (user.isFrozen) throw new AccountFrozenError();

        // MFA 第二因素（注意：成功前唔可以 reset rate limit，否則 TOTP 可被無限暴力嘗試）
        if (user.mfaEnabled) {
          if (!totpCode) throw new MfaRequiredError();
          if (!user.mfaSecretEnc) throw new InvalidTotpError();
          try {
            const secret = decryptMfaSecret(JSON.parse(user.mfaSecretEnc));
            if (!verifyTotp(secret, totpCode)) throw new InvalidTotpError();
          } catch (e) {
            if (e instanceof InvalidTotpError) throw e;
            throw new InvalidTotpError();
          }
        }

        const firstCompany = user.companies[0];
        // 訂閱閘門（以公司收費、無試用）：非 OWNER 成員在公司訂閱未生效時擋登入。
        // OWNER 是付款人，可登入前往付款頁（dashboard layout 會限制其頁面）。
        if (
          firstCompany &&
          firstCompany.role !== "OWNER" &&
          firstCompany.company.subscriptionStatus !== "ACTIVE"
        ) {
          throw new SubscriptionInactiveError();
        }

        // 全部驗證通過先 reset 計數
        await Promise.all([rateLimitReset(emailKey), rateLimitReset(ipKey)]);
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          activeCompanyId: firstCompany?.companyId ?? null,
          activeRole: firstCompany?.role ?? null,
        };
      },
    }),
  ],
});

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
    activeCompanyId: string | null;
    activeRole: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    activeCompanyId?: string | null;
    activeRole?: string | null;
  }
}
