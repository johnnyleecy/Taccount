import { connection } from "next/server";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { AuditList } from "@/components/audit-list";
import { getActiveMembership } from "@/server/authz";

export const metadata = { title: "操作紀錄 — 公家 T Account" };
export const instant = false;

export default async function AuditPage() {
  await connection(); // Auth.js 初始化含 crypto.getRandomValues，需於請求時渲染
  const session = await auth();
  const membership = await getActiveMembership(session);
  if (!membership || (membership.role !== "ADMIN" && membership.role !== "OWNER")) {
    redirect("/dashboard");
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">操作紀錄（審計日誌）</h1>
      <AuditList />
    </div>
  );
}
