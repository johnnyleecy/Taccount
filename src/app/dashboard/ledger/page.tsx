import { TrialBalance } from "@/components/trial-balance";

export const metadata = { title: "帳目總數對唔對（試算表） — 公家 T Account" };

export default function LedgerPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">帳目總數對唔對（試算表）</h1>
      <TrialBalance />
    </div>
  );
}
