import { BillingManager } from "@/components/billing-manager";

export const metadata = { title: "付款與訂閱 — 公家 T Account" };

export default function BillingPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">付款與訂閱</h1>
      <BillingManager />
    </div>
  );
}
