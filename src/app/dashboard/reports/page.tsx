import { Reports } from "@/components/reports";

export const metadata = { title: "報告 — 公家 T Account" };

export default function ReportsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">報告（財務報表）</h1>
      <Reports />
    </div>
  );
}
