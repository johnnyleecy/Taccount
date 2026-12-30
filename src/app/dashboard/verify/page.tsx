import { ChainVerify } from "@/components/chain-verify";

export const metadata = { title: "帳目防改檢查 — 公家 T Account" };

export default function VerifyPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">帳目防改檢查（防竄改校驗）</h1>
      <ChainVerify />
    </div>
  );
}
