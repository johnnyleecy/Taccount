/**
 * 接受邀請 API：
 *  - 已登入且信箱相符 → 直接綁定公司
 *  - 使用者已存在但未登入 → 409 LOGIN_REQUIRED（前端導向登入）
 *  - 全新使用者 → 建立帳號（bcrypt 密碼）+ 綁定
 * 安全：同源檢查、IP 限流、密碼長度上限（bcrypt 72 bytes）、原子接受邀請
 */
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/auth";
import { prisma } from "@/server/db";
import { acceptInvitation, checkInvitation } from "@/server/invite";
import { exceedsBodyLimit, getClientIp, isSameOriginRequest } from "@/server/security";
import { rateLimit } from "@/server/rate-limit";

const MAX_ATTEMPTS = 30;
const WINDOW_SEC = 15 * 60;

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ code: "CSRF", message: "來源驗證失敗" }, { status: 403 });
  }
  if (exceedsBodyLimit(req, 16 * 1024)) {
    return NextResponse.json({ code: "PAYLOAD_TOO_LARGE", message: "請求內容過大" }, { status: 413 });
  }
  const ip = getClientIp(req);
  const limit = await rateLimit(`invite-accept:${ip}`, MAX_ATTEMPTS, WINDOW_SEC);
  if (!limit.ok) {
    return NextResponse.json({ code: "RATE_LIMITED", message: "嘗試次數過多，請稍後再試" }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const token = String(body.token ?? "").slice(0, 2000);
  const name = String(body.name ?? "").trim();
  const password = String(body.password ?? "");

  const check = await checkInvitation(token);
  if (!check.ok) {
    return NextResponse.json(
      { code: check.reason, message: "邀請連結無效、已過期或已被使用" },
      { status: check.reason === "EXPIRED" ? 410 : check.reason === "ACCEPTED" ? 409 : 400 },
    );
  }

  const session = await auth();
  const sessionEmail = session?.user?.email?.toLowerCase() ?? null;
  const inviteEmail = check.email.toLowerCase();

  // 已登入但係另一個帳號：唔可以幫其他人接受邀請
  if (sessionEmail && sessionEmail !== inviteEmail) {
    return NextResponse.json(
      { code: "WRONG_ACCOUNT", message: "請先登出，再用受邀嘅電郵登入" },
      { status: 403 },
    );
  }

  // 已登入：必須是受邀信箱本人
  if (session?.user?.id && sessionEmail === inviteEmail) {
    try {
      const r = await acceptInvitation(check.invitationId, session.user.id, ip, sessionEmail);
      return NextResponse.json({ ok: true, companyId: r.companyId });
    } catch (e) {
      return NextResponse.json(
        { code: "ACCEPT_FAILED", message: e instanceof Error ? e.message : "接受邀請失敗" },
        { status: 409 },
      );
    }
  }

  // 使用者已存在但未登入
  if (check.userExists) {
    return NextResponse.json({ code: "LOGIN_REQUIRED" }, { status: 409 });
  }

  // 全新使用者：建立帳號
  if (
    !name ||
    name.length > 50 ||
    password.length < 8 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    return NextResponse.json(
      { code: "WEAK_INPUT", message: "請提供姓名（最多 50 字）與 8 位以上密碼（最多 72 bytes）" },
      { status: 400 },
    );
  }

  let userId: string;
  try {
    const user = await prisma.user.create({
      data: {
        email: inviteEmail,
        name,
        passwordHash: await bcrypt.hash(password, 12),
        emailVerified: new Date(),
      },
    });
    userId = user.id;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ code: "LOGIN_REQUIRED" }, { status: 409 });
    }
    console.error("[invite/accept] create user failed:", e);
    return NextResponse.json({ code: "INTERNAL", message: "接受邀請失敗，請稍後再試" }, { status: 500 });
  }

  try {
    const r = await acceptInvitation(check.invitationId, userId, ip, inviteEmail);
    return NextResponse.json({ ok: true, companyId: r.companyId });
  } catch (e) {
    // 邀請爭奪失敗：清走啱啱建立但未入公司嘅帳號
    await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    return NextResponse.json(
      { code: "ACCEPT_FAILED", message: e instanceof Error ? e.message : "接受邀請失敗" },
      { status: 409 },
    );
  }
}
