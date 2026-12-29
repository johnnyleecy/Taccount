"use client";

import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { friendlyError } from "@/lib/display";
import { markOnboardingStep } from "@/lib/onboarding";

/**
 * Hash 鏈完整性校驗工具：
 * 逐筆重新計算 SHA-256（Hash_n = SHA256(Hash_{n-1} + Data_n)），
 * 與資料庫儲存值比對。任何後台 SQL 竄改都會使鏈斷裂。
 */
export function ChainVerify() {
  const verifyQ = trpc.ledger.verifyChain.useQuery(undefined, {
    enabled: false,
  });

  async function run() {
    const res = await verifyQ.refetch();
    if (res.data) markOnboardingStep("verifyRan");
  }

  const result = verifyQ.data;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <p className="inline-flex items-start gap-1.5 text-sm text-slate-600">
          <span>
            系統會逐筆重新計算防改紀錄碼（hash 鏈），再同資料庫存檔比對。
            如果有人在後台直接改過帳目，呢度會即刻顯示邊一筆有問題。
          </span>
          <InfoTip text="帳目防改檢查：逐筆重算防改紀錄碼，確認帳目冇被人改過。" />
        </p>
        <Button
          variant="primary"
          loading={verifyQ.isFetching}
          icon={<Icon name="shield" size={16} />}
          onClick={run}
        >
          {verifyQ.isFetching ? "檢查中…" : "重新檢查全部分錄"}
        </Button>

        {verifyQ.error && (
          <p className="text-sm text-red-600">{friendlyError(verifyQ.error)}</p>
        )}

        {result && (
          <div
            className={`rounded-xl border p-5 ${
              result.ok ? "bg-green-50 border-green-200" : "bg-red-50 border-red-200"
            }`}
          >
            {result.ok ? (
              <div className="space-y-2">
                <p className="font-semibold text-green-700">
                  ✅ 通過 — 已檢查 {result.checked} 筆帳目，暫時冇發現被人改過
                </p>
                <p className="text-xs text-green-600 font-mono">
                  起始防改碼：{result.genesisHash}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="font-semibold text-red-700">
                  🚨 發現 {result.broken.length} 處防改紀錄對唔上！帳目可能被人改過！
                </p>
                {result.broken.map((b) => (
                  <div
                    key={b.entryNo}
                    className="text-xs bg-white rounded border border-red-200 p-3 space-y-1"
                  >
                    <p>帳目 #{b.entryNo}</p>
                    <p className="font-mono break-all">資料庫儲存嘅防改碼：{b.stored}</p>
                    <p className="font-mono break-all">重新計算應得嘅防改碼：{b.expected}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
