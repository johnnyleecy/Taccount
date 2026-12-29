import { connection } from "next/server";
import { auth } from "@/auth";
import { DashboardOverview } from "@/components/dashboard-overview";
import { getActiveMembership } from "@/server/authz";

export const metadata = { title: "claudecode_account Dashboard" };
export const instant = false; // 需要 session 嚟決定係咪 ADMIN（作廢分錄 button）

export default async function DashboardPage() {
  await connection(); // Auth.js 初始化含 crypto.getRandomValues，需於請求時渲染
  const session = await auth();
  const membership = await getActiveMembership(session);
  const isAdmin = membership?.role === "ADMIN" || membership?.role === "OWNER";
  return <DashboardOverview isAdmin={isAdmin} />;
}
