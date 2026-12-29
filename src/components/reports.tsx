"use client";

import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { CashFlow } from "@/components/cash-flow";
import { Icon } from "@/components/icons";
import { ButtonLink } from "@/components/ui/button";
import { formatMoney, friendlyError } from "@/lib/display";
import { markOnboardingStep } from "@/lib/onboarding";

/** 資產負債表 + 損益表（快照增量模型產出，含會計恆等式驗證） */
export function Reports() {
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const bs = trpc.ledger.balanceSheet.useQuery({ period });
  const is = trpc.ledger.incomeStatement.useQuery({ period });

  useEffect(() => {
    markOnboardingStep("reportViewed");
  }, []);

  const noData =
    bs.data !== undefined &&
    is.data !== undefined &&
    Number(bs.data.totalAssets) === 0 &&
    Number(bs.data.totalLiabilities) === 0 &&
    Number(bs.data.totalEquity) === 0 &&
    Number(is.data.revenue) === 0 &&
    Number(is.data.cogs) === 0 &&
    Number(is.data.expenses) === 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <label htmlFor="reports-period" className="text-sm text-slate-600">
          月份
        </label>
        <input
          id="reports-period"
          type="month"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
      </div>

      {(bs.error || is.error) && (
        <p className="text-sm text-red-600">{friendlyError(bs.error ?? is.error)}</p>
      )}

      {noData ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500 space-y-3">
          <p>呢個月未有帳目紀錄，記返一筆先有數睇。</p>
          <ButtonLink href="/dashboard/entries/new" variant="primary" size="sm" icon={<Icon name="plus" size={14} />}>
            記一筆帳
          </ButtonLink>
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {/* 資產負債表 */}
            <section className="bg-white rounded-xl border border-slate-200 p-6">
              <h2 className="font-semibold mb-4">
                公司資產同欠款（資產負債表）
                <span className="ml-2 text-xs font-normal text-slate-500">
                  {bs.data?.period ?? period}
                </span>
              </h2>
              {bs.isLoading ? (
                <p className="text-sm text-slate-500">載入中…</p>
              ) : bs.data ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <h3 className="font-medium text-slate-600 text-xs mb-1">擁有嘅嘢（資產）</h3>
                    {bs.data.assets.map((a) => (
                      <div key={a.code} className="flex justify-between py-0.5">
                        <span className="text-slate-600">
                          {a.code} {a.name}
                        </span>
                        <span className="font-mono">
                          {Number(a.balance) > 0 ? formatMoney(a.balance) : ""}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
                      <span>資產合計</span>
                      <span className="font-mono">{formatMoney(bs.data.totalAssets)}</span>
                    </div>
                  </div>
                  <div>
                    <h3 className="font-medium text-slate-600 text-xs mb-1">欠人嘅錢（負債）</h3>
                    {bs.data.liabilities.map((a) => (
                      <div key={a.code} className="flex justify-between py-0.5">
                        <span className="text-slate-600">
                          {a.code} {a.name}
                        </span>
                        <span className="font-mono">
                          {Number(a.balance) < 0 ? formatMoney(Math.abs(Number(a.balance))) : ""}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
                      <span>負債合計</span>
                      <span className="font-mono">
                        {formatMoney(Math.abs(Number(bs.data.totalLiabilities)))}
                      </span>
                    </div>
                  </div>
                  <div>
                    <h3 className="font-medium text-slate-600 text-xs mb-1">老闆資本（資本）</h3>
                    {bs.data.equity.map((a) => (
                      <div key={a.code} className="flex justify-between py-0.5">
                        <span className="text-slate-600">
                          {a.code} {a.name}
                        </span>
                        <span className="font-mono">
                          {Number(a.balance) < 0 ? formatMoney(Math.abs(Number(a.balance))) : ""}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between py-0.5">
                      <span className="text-slate-600">累計賺蝕</span>
                      <span className="font-mono">
                        {Number(bs.data.netIncome) < 0
                          ? formatMoney(Math.abs(Number(bs.data.netIncome)))
                          : ""}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
                      <span>欠款＋資本合計</span>
                      <span className="font-mono">
                        {formatMoney(
                          Math.abs(Number(bs.data.totalLiabilities)) +
                            Math.abs(Number(bs.data.totalEquity)) +
                            Math.abs(Number(bs.data.netIncome)),
                        )}
                      </span>
                    </div>
                  </div>
                  <p
                    className={`text-xs rounded-lg px-3 py-2 border ${
                      bs.data.identityHolds
                        ? "text-green-700 bg-green-50 border-green-200"
                        : "text-red-700 bg-red-50 border-red-200"
                    }`}
                  >
                    {bs.data.identityHolds
                      ? "✓ 帳目整體對數：資產 + 成本 + 費用 ＝ 負債 + 資本 + 收入"
                      : "✗ 帳目整體唔對數，請即刻去做「帳目防改檢查」"}
                  </p>
                </div>
              ) : null}
            </section>

            {/* 損益表 */}
            <section className="bg-white rounded-xl border border-slate-200 p-6">
              <h2 className="font-semibold mb-4">
                公司賺定蝕（損益表）
                <span className="ml-2 text-xs font-normal text-slate-500">
                  {is.data?.period ?? period} 本期
                </span>
              </h2>
              {is.isLoading ? (
                <p className="text-sm text-slate-500">載入中…</p>
              ) : is.data ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <h3 className="font-medium text-slate-600 text-xs mb-1">收入</h3>
                    {is.data.rows
                      .filter((r) => r.type === "REVENUE")
                      .map((r) => (
                        <div key={r.code} className="flex justify-between py-0.5">
                          <span className="text-slate-600">
                            {r.code} {r.name}
                          </span>
                          <span className="font-mono">{formatMoney(r.amount)}</span>
                        </div>
                      ))}
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
                      <span>收入合計</span>
                      <span className="font-mono">{formatMoney(is.data.revenue)}</span>
                    </div>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">銷貨成本（貨品成本）</span>
                    <span className="font-mono">{formatMoney(is.data.cogs)}</span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>毛利</span>
                    <span className="font-mono">{formatMoney(is.data.grossProfit)}</span>
                  </div>
                  <div>
                    <h3 className="font-medium text-slate-600 text-xs mb-1">費用</h3>
                    {is.data.rows
                      .filter((r) => r.type === "EXPENSE")
                      .map((r) => (
                        <div key={r.code} className="flex justify-between py-0.5">
                          <span className="text-slate-600">
                            {r.code} {r.name}
                          </span>
                          <span className="font-mono">{formatMoney(r.amount)}</span>
                        </div>
                      ))}
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
                      <span>費用合計</span>
                      <span className="font-mono">{formatMoney(is.data.expenses)}</span>
                    </div>
                  </div>
                  <div
                    className={`flex justify-between rounded-lg px-3 py-2 font-bold ${
                      Number(is.data.netIncome) >= 0 ? "bg-green-50" : "bg-red-50"
                    }`}
                  >
                    <span>本期淨利（賺／蝕）</span>
                    <span className="font-mono">
                      {Number(is.data.netIncome) >= 0 ? "賺 " : "蝕 "}
                      {formatMoney(Math.abs(Number(is.data.netIncome)))}
                    </span>
                  </div>
                </div>
              ) : null}
            </section>
          </div>

          {/* 現金流量表（全寬） */}
          <CashFlow period={period} />
        </>
      )}
    </div>
  );
}
