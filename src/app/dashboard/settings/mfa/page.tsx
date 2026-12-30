import { MfaManager } from "@/components/mfa-manager";

export const metadata = { title: "登入雙重認證 — 公家 T Account" };

export default function MfaSettingsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">登入雙重認證（MFA）</h1>
      <MfaManager />
    </div>
  );
}
