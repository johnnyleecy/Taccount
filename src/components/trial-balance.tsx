"use client";

import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { ButtonLink } from "@/components/ui/button";
import { formatDate, formatMoney, friendlyError } from "@/lib/display";

const TYPE_LABEL: Record<string, string> = {
  ASSET: "資產",
  LIABILITY: "負債",
  EQUITY: "資本",
  REVENUE: "收入",
  COGS: "銷貨成本",
  EXPENSE: "費用",
};

/** 試算表：逐筆交易檢視（每筆分錄顯示借/貸對應科目），科目彙總收合於下方 */
export function TrialBalance() {
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const q = trpc.ledger.entriesByPeriod.useQuery({ period });
  const summary = trpc.ledger.trialBalance.useQuery({ period });

  const entries = q.data?.entries;
  const totals = useMemo(() => {
    const posted = (entries ?? []).filter((e) => e.status === "POSTED");
    return {
      totalDebit: posted.reduce((s, e) => s + e.lines.reduce((x, l) => x + Number(l.debit), 0), 0),
      totalCredit: posted.reduce((s, e) => s + e.lines.reduce((x, l) => x + Number(l.credit), 0), 0),
    };
  }, [entries]);
  const balanced = totals.totalDebit === totals.totalCredit;

  const groups = useMemo(() => {
    const rows = summary.data?.rows ?? [];
    const m = new Map<string, typeof rows>();
    for (const r of rows) {
      if (!m.has(r.type)) m.set(r.type, []);
      m.get(r.type)!.push(r);
    }
    return m;
  }, [summary.data]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="trial-balance-period" className="text-sm text-slate-600">
          月份
        </label>
        <input
          id="trial-balance-period"
          type="month"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <span className="text-xs text-slate-400">逐筆睇呢個月嘅帳目</span>
      </div>

      {q.isLoading ? (
        <p className="text-sm text-slate-500">載入中…</p>
      ) : q.error ? (
        <p className="text-sm text-red-600">{friendlyError(q.error)}</p>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
                <th className="py-2 px-4">科目編號</th>
                <th className="py-2 px-4">會計科目</th>
                <th className="py-2 px-4 text-right">借方（錢去邊）</th>
                <th className="py-2 px-4 text-right">貸方（錢從邊嚟）</th>
              </tr>
            </thead>
            {!entries || entries.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={4} className="py-8 px-4 text-center text-slate-500 text-sm">
                    <p>呢個月未有帳目紀錄。</p>
                    <div className="mt-3">
                      <ButtonLink href="/dashboard/entries/new" variant="primary" size="sm" icon={<Icon name="plus" size={14} />}>
                        記一筆帳
                      </ButtonLink>
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : (
              entries.map((e) => {
                const isVoid = e.status === "VOID";
                const debitLines = e.lines.filter((l) => Number(l.debit) > 0);
                const creditLines = e.lines.filter((l) => Number(l.credit) > 0);
                return (
                  <tbody key={e.entryNo}>
                    {/* 交易標頭列 */}
                    <tr className="bg-slate-100/60">
                      <td
                        colSpan={4}
                        className={`py-1.5 px-4 text-xs font-semibold ${
                          isVoid ? "text-slate-400" : "text-slate-600"
                        }`}
                      >
                        #{String(e.entryNo).padStart(3, "0")} · {formatDate(e.entryDate)} ·{" "}
                        {e.description}
                        {isVoid && (
                          <span className="ml-2 text-red-500 border border-red-200 rounded px-1 font-normal">
                            已作廢（唔計入合計）
                          </span>
                        )}
                      </td>
                    </tr>
                    {debitLines.map((l, i) => (
                      <tr key={`d-${l.accountCode}-${i}`} className={`border-b border-slate-100 ${isVoid ? "text-slate-400" : ""}`}>
                        <td className="py-1.5 px-4 font-mono">{l.accountCode}</td>
                        <td className="py-1.5 px-4">{l.account.name}</td>
                        <td className="py-1.5 px-4 text-right font-mono">
                          {formatMoney(l.debit)}
                        </td>
                        <td className="py-1.5 px-4 text-right font-mono"></td>
                      </tr>
                    ))}
                    {creditLines.map((l, i) => (
                      <tr key={`c-${l.accountCode}-${i}`} className={`border-b border-slate-100 ${isVoid ? "text-slate-400" : ""}`}>
                        <td className="py-1.5 px-4 font-mono">{l.accountCode}</td>
                        <td className="py-1.5 px-4">{l.account.name}</td>
                        <td className="py-1.5 px-4 text-right font-mono"></td>
                        <td className="py-1.5 px-4 text-right font-mono">
                          {formatMoney(l.credit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                );
              })
            )}
            <tfoot>
              <tr className="bg-slate-50 border-t-2 border-slate-300 font-semibold">
                <td className="py-2 px-4" colSpan={2}>
                  合計
                  <span
                    className={`ml-3 text-xs font-medium ${
                      balanced ? "text-green-600" : "text-red-600"
                    }`}
                  >
                    {balanced ? "✓ 左右對數" : "✗ 左右唔對數"}
                  </span>
                </td>
                <td className="py-2 px-4 text-right font-mono">{formatMoney(totals.totalDebit)}</td>
                <td className="py-2 px-4 text-right font-mono">{formatMoney(totals.totalCredit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* 科目彙總（截至本期累計餘額） */}
      <details className="bg-white rounded-xl border border-slate-200">
        <summary className="px-6 py-3 text-sm font-semibold cursor-pointer select-none">
          每個科目嘅累計總數（截至呢個月）
        </summary>
        <div className="px-6 pb-4">
          {summary.isLoading ? (
            <p className="text-sm text-slate-500">載入中…</p>
          ) : summary.error ? (
            <p className="text-sm text-red-600">{friendlyError(summary.error)}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
                  <th className="py-2 px-4">科目編號</th>
                  <th className="py-2 px-4">會計科目</th>
                  <th className="py-2 px-4 text-right">借方（錢去邊）</th>
                  <th className="py-2 px-4 text-right">貸方（錢從邊嚟）</th>
                </tr>
              </thead>
              {groups.size === 0 ? (
                <tbody>
                  <tr>
                    <td colSpan={4} className="py-6 px-4 text-center text-slate-400">
                      呢個月未有科目餘額。
                    </td>
                  </tr>
                </tbody>
              ) : (
                [...groups.entries()].map(([type, rows]) => (
                  <tbody key={type}>
                    <tr className="bg-slate-100/60">
                      <td colSpan={4} className="py-1.5 px-4 font-semibold text-slate-600 text-xs">
                        {TYPE_LABEL[type] ?? type}
                      </td>
                    </tr>
                    {rows.map((r) => (
                      <tr key={r.code} className="border-b border-slate-100">
                        <td className="py-1.5 px-4 font-mono">{r.code}</td>
                        <td className="py-1.5 px-4">{r.name}</td>
                        <td className="py-1.5 px-4 text-right font-mono">
                          {Number(r.debit) > 0 ? formatMoney(r.debit) : ""}
                        </td>
                        <td className="py-1.5 px-4 text-right font-mono">
                          {Number(r.credit) > 0 ? formatMoney(r.credit) : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))
              )}
              {summary.data && (
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-300 font-semibold">
                    <td className="py-2 px-4" colSpan={2}>
                      合計
                      <span
                        className={`ml-3 text-xs font-medium ${
                          summary.data.balanced ? "text-green-600" : "text-red-600"
                        }`}
                      >
                        {summary.data.balanced ? "✓ 左右對數" : "✗ 左右唔對數"}
                      </span>
                    </td>
                    <td className="py-2 px-4 text-right font-mono">
                      {formatMoney(summary.data.totalDebit)}
                    </td>
                    <td className="py-2 px-4 text-right font-mono">
                      {formatMoney(summary.data.totalCredit)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </div>
      </details>
    </div>
  );
}
