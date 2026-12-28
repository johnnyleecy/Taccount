import { DashboardOverview } from "@/components/dashboard-overview";

export const metadata = { title: "claudecode_account Dashboard" };

export default function DashboardPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">claudecode_account Dashboard</h1>
      <DashboardOverview />
    </div>
  );
}
