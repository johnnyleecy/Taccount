import { connection } from "next/server";
import { auth } from "@/auth";
import { EntriesList } from "@/components/entries-list";
import { getActiveMembership } from "@/server/authz";

export const metadata = { title: "帳目紀錄 — 公家 T Account" };
export const instant = false;

export default async function EntriesPage() {
  await connection(); // Auth.js 初始化含 crypto.getRandomValues，需於請求時渲染
  const session = await auth();
  const membership = await getActiveMembership(session);
  const isAdmin = membership?.role === "ADMIN" || membership?.role === "OWNER";
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">帳目紀錄</h1>
      <EntriesList isAdmin={isAdmin} />
    </div>
  );
}
