/**
 * 共用的權限程序（OWASP A01 — 每次請求以 DB 重新驗證，唔信 stale JWT role）：
 *  - authed：登入 + 若已選公司，必須仍然係該公司成員（防被移除後仍讀寫）
 *  - admin：登入 + 公司成員且 DB 角色為 ADMIN/OWNER
 *  - adminOnly：登入 + 公司成員且 DB 角色為 ADMIN（OWNER 不含）
 *  - assertActiveAccount：查 DB 驗證帳號未凍結、公司訂閱有效、activeCompanyId 成員資格
 *
 * 注意：tRPC 11.19 對「鏈式 .use() / unstable_pipe」的 ctx 型別收窄失效，
 * 因此權限檢查集中在單一 middleware 內完成（單層 next({ctx}) 收窄正常）。
 */
import { TRPCError } from "@trpc/server";
import { procedure, middleware } from "@/server/trpc/init";
import type { Context } from "@/server/trpc/context";

type AuthedSession = NonNullable<Context["session"]>;

type MembershipInfo = {
  companyId: string;
  role: "OWNER" | "ADMIN" | "ACCOUNTANT" | "VIEWER";
};

/**
 * 帳號／租戶狀態檢查（每次請求 PK 查詢，非表掃描）：
 *  - 用戶被凍結 → 401
 *  - activeCompanyId 必須仍存在 user_companies（唔信 30 日 JWT 舊資料）
 *  - 非 OWNER 且所屬公司訂閱非 ACTIVE → 401（用 DB 角色，唔用 JWT 角色）
 */
async function assertActiveAccount(ctx: Context): Promise<MembershipInfo | null> {
  const userId = ctx.session?.user?.id;
  if (!userId) return null;
  const user = await ctx.prisma.user.findUnique({
    where: { id: userId },
    select: { isFrozen: true },
  });
  if (!user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "請重新登入" });
  }
  if (user.isFrozen) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "帳號已被凍結，請聯絡管理員" });
  }
  const companyId = ctx.session?.activeCompanyId;
  if (!companyId) return null;

  const membership = await ctx.prisma.userCompany.findUnique({
    where: { userId_companyId: { userId, companyId } },
    select: {
      role: true,
      company: { select: { subscriptionStatus: true } },
    },
  });
  if (!membership) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "你已唔係呢間公司嘅成員，請重新登入或重新選擇公司",
    });
  }
  if (membership.role !== "OWNER" && membership.company.subscriptionStatus !== "ACTIVE") {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "公司訂閱未生效，請聯絡公司負責人" });
  }
  return { companyId, role: membership.role };
}

export const authed = procedure.use(
  middleware(async ({ ctx, next }) => {
    if (!ctx.session?.user?.id) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "未登入" });
    }
    const membership = await assertActiveAccount(ctx);
    return next({
      ctx: {
        ...ctx,
        session: {
          ...ctx.session,
          // 以 DB 角色覆蓋 JWT 角色，角色被降權即時生效
          activeRole: membership?.role ?? ctx.session.activeRole,
        } as AuthedSession,
      },
    });
  }),
);

export const admin = procedure.use(
  middleware(async ({ ctx, next }) => {
    if (!ctx.session?.user?.id) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "未登入" });
    }
    if (!ctx.session.activeCompanyId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });
    }
    const membership = await assertActiveAccount(ctx);
    if (!membership) {
      throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });
    }
    const role = membership.role;
    if (role !== "ADMIN" && role !== "OWNER") {
      throw new TRPCError({ code: "FORBIDDEN", message: "需要管理員權限" });
    }
    return next({
      ctx: {
        ...ctx,
        session: {
          ...ctx.session,
          activeCompanyId: membership.companyId,
          activeRole: role,
        } as AuthedSession & { activeCompanyId: string; activeRole: "ADMIN" | "OWNER" },
      },
    });
  }),
);

/** 僅 ADMIN（OWNER 不含）：邀請功能專用（OWNER 無邀請權限） */
export const adminOnly = procedure.use(
  middleware(async ({ ctx, next }) => {
    if (!ctx.session?.user?.id) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "未登入" });
    }
    if (!ctx.session.activeCompanyId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });
    }
    const membership = await assertActiveAccount(ctx);
    if (!membership) {
      throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });
    }
    const role = membership.role;
    if (role !== "ADMIN") {
      throw new TRPCError({ code: "FORBIDDEN", message: "需要管理員權限（ADMIN）" });
    }
    return next({
      ctx: {
        ...ctx,
        session: {
          ...ctx.session,
          activeCompanyId: membership.companyId,
          activeRole: role,
        } as AuthedSession & { activeCompanyId: string; activeRole: "ADMIN" },
      },
    });
  }),
);
