import { prisma } from "@/server/db";

/**
 * Server Component 用：以 DB 重新確認目前 activeCompanyId 嘅成員資格同角色，
 * 唔信 stale JWT（被移除／降權即時反映）。
 */
export async function getActiveMembership(session: {
  user?: { id?: string | null } | null;
  activeCompanyId?: string | null;
} | null): Promise<{ companyId: string; role: "OWNER" | "ADMIN" | "ACCOUNTANT" | "VIEWER" } | null> {
  const userId = session?.user?.id;
  const companyId = session?.activeCompanyId;
  if (!userId || !companyId) return null;
  const membership = await prisma.userCompany.findUnique({
    where: { userId_companyId: { userId, companyId } },
    select: { companyId: true, role: true },
  });
  return membership;
}
