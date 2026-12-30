import { connection } from "next/server";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { InvitesManager } from "@/components/invites-manager";
import { getActiveMembership } from "@/server/authz";

export const metadata = { title: "邀請同事 — 公家 T Account" };
export const instant = false;

export default async function InvitesPage() {
  await connection(); // Auth.js 初始化含 crypto.getRandomValues，需於請求時渲染
  const session = await auth();
  // 邀請僅 ADMIN（OWNER 無邀請功能）；以 DB 角色為準
  const membership = await getActiveMembership(session);
  if (!membership || membership.role !== "ADMIN") {
    redirect("/dashboard");
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">邀請同事（成員邀請）</h1>
      <InvitesManager />
    </div>
  );
}
