"use client";

/**
 * MFA（TOTP）設定：
 *  - 啟用：驗證密碼 → 顯示 secret/otpauth URI（只出現一次）→ 輸入驗證器 6 位碼確認
 *  - 停用：需密碼 + 現行 TOTP
 */
import { useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/display";

export function MfaManager() {
  const statusQ = trpc.mfa.status.useQuery();
  const beginM = trpc.mfa.beginEnable.useMutation();
  const confirmM = trpc.mfa.confirmEnable.useMutation();
  const disableM = trpc.mfa.disable.useMutation();

  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string; enrollmentToken: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  if (statusQ.isLoading) return <p className="text-sm text-slate-500">載入中…</p>;

  async function begin() {
    setError(null);
    setMsg(null);
    try {
      const r = await beginM.mutateAsync({ password });
      setSetup(r);
      setPassword("");
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  async function confirm() {
    if (!setup) return;
    setError(null);
    try {
      await confirmM.mutateAsync({ enrollmentToken: setup.enrollmentToken, totp: code });
      setSetup(null);
      setCode("");
      setMsg("✅ 登入雙重認證已開啟，下次登入要輸入驗證器顯示嘅 6 位數字");
      statusQ.refetch();
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  async function disable() {
    setError(null);
    setMsg(null);
    try {
      await disableM.mutateAsync({ password, totp: code });
      setMsg("✅ 登入雙重認證已停用，之後登入只需要密碼");
      setPassword("");
      setCode("");
      statusQ.refetch();
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  const enabled = statusQ.data?.mfaEnabled ?? false;

  return (
    <div className="space-y-6 max-w-xl">
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">登入雙重認證（驗證器 App）</h2>
            <p className="text-xs text-slate-500 mt-1">
              開啟後，每次登入除咗密碼，仲要輸入手機驗證器 App 顯示嘅 6 位數字。
            </p>
            <p className="text-sm text-slate-500 mt-1">
              狀態：
              {enabled ? (
                <span className="text-green-600 font-medium">已開啟</span>
              ) : (
                <span className="text-red-500 font-medium">未開啟</span>
              )}
            </p>
          </div>
        </div>

        {!enabled && !setup && (
          <div className="mt-4 space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="先輸入而家嘅密碼"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <Button
              variant="primary"
              loading={beginM.isPending}
              disabled={!password}
              icon={<Icon name="key" size={16} />}
              onClick={begin}
            >
              開始設定雙重認證
            </Button>
          </div>
        )}

        {setup && (
          <div className="mt-4 space-y-3">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2">
              <p className="text-sm text-slate-600">
                用手機驗證器 App（例如 Google Authenticator / Authy）輸入以下金鑰：
              </p>
              <p className="font-mono text-sm bg-white rounded p-2 break-all border border-slate-200">
                {setup.secret}
              </p>
              <details className="text-xs text-slate-500">
                <summary>進階：用連結匯入（otpauth URI）</summary>
                <p className="font-mono break-all mt-1">{setup.uri}</p>
              </details>
            </div>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="輸入驗證器顯示嘅 6 位數字"
              maxLength={6}
              inputMode="numeric"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-[0.3em]"
            />
            <Button
              variant="primary"
              loading={confirmM.isPending}
              disabled={code.length !== 6}
              icon={<Icon name="shield" size={16} />}
              onClick={confirm}
            >
              確認並開啟雙重認證
            </Button>
          </div>
        )}

        {enabled && (
          <div className="mt-4 space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="而家嘅密碼"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="而家驗證器顯示嘅 6 位數字"
              maxLength={6}
              inputMode="numeric"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-[0.3em]"
            />
            <Button
              variant="danger"
              loading={disableM.isPending}
              disabled={!password || code.length !== 6}
              icon={<Icon name="trash" size={16} />}
              onClick={disable}
            >
              停用雙重認證
            </Button>
          </div>
        )}

        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
        {msg && <p className="text-sm text-green-600 mt-3">{msg}</p>}
      </div>
    </div>
  );
}
