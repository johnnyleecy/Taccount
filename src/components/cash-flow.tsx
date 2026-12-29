"use client";

import { trpc } from "@/lib/trpc/client";
import { formatMoney } from "@/lib/display";

const fmt = formatMoney;

type SectionData = {
  rows: { code: string; name: string; amount: unknown }[];
  total: unknown;
};

function AmountSection({
  title,
  totalLabel,
  data,
}: {
  title: string;
  totalLabel: string;
  data: SectionData;
}) {
  return (
    <div>
      <h3 className="font-medium text-slate-600 text-xs mb-1">{title}</h3>
      {data.rows.length === 0 ? (
        <p className="py-0.5 text-slate-400">呢個月冇呢類現金出入</p>
      ) : (
        data.rows.map((r) => (
          <div key={r.code} className="flex justify-between py-0.5">
            <span className="text-slate-600">{r.name}</span>
            <span className="font-mono">{fmt(r.amount)}</span>
          </div>
        ))
      )}
      <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
        <span>{totalLabel}</span>
        <span className="font-mono">{fmt(data.total)}</span>
      </div>
    </div>
  );
}

/** 現金流量表（直接法）：與資產負債表/損益表共用期別 */
export function CashFlow({ period }: { period: string }) {
  const q = trpc.ledger.cashFlow.useQuery({ period });

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-6">
      <h2 className="font-semibold mb-4">
        現金出入（現金流量表）
        <span className="ml-2 text-xs font-normal text-slate-500">{q.data?.period ?? period}</span>
      </h2>
      {q.isLoading ? (
        <p className="text-sm text-slate-500">載入中…</p>
      ) : q.error ? (
        <p className="text-sm text-red-600">現金數載入失敗，請再試一次。</p>
      ) : q.data ? (
        <div className="space-y-3 text-sm">
          <div className="flex justify-between py-0.5">
            <span className="text-slate-600">期初現金</span>
            <span className="font-mono">{fmt(q.data.openingCash)}</span>
          </div>

          <AmountSection
            title="日常營運嘅現金出入（營業活動）"
            totalLabel="日常營運合計"
            data={q.data.operating}
          />
          <AmountSection
            title="買賣資產嘅現金出入（投資活動）"
            totalLabel="投資活動合計"
            data={q.data.investing}
          />
          <AmountSection
            title="借錢／老闆注資嘅現金出入（籌資活動）"
            totalLabel="籌資活動合計"
            data={q.data.financing}
          />

          <div className="border-t border-slate-200 pt-1">
            <div className="flex justify-between py-0.5 font-semibold">
              <span>三類活動合計</span>
              <span className="font-mono">{fmt(q.data.totalFlows)}</span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-slate-600">本期現金淨變動（期末 − 期初）</span>
              <span className="font-mono">{fmt(q.data.netChange)}</span>
            </div>
            <div className="flex justify-between py-0.5 font-semibold">
              <span>期末現金</span>
              <span className="font-mono">{fmt(q.data.closingCash)}</span>
            </div>
          </div>

          <p
            className={`text-xs rounded-lg px-3 py-2 border ${
              q.data.reconciled
                ? "text-green-700 bg-green-50 border-green-200"
                : "text-red-700 bg-red-50 border-red-200"
            }`}
          >
            {q.data.reconciled
              ? `✓ 現金數對得上：現金出入合計 ${fmt(q.data.totalFlows)} ＝ 期末 − 期初 ${fmt(q.data.netChange)}`
              : `✗ 現金數對唔上：現金出入合計 ${fmt(q.data.totalFlows)} ≠ 期末 − 期初 ${fmt(q.data.netChange)}，請去做「帳目防改檢查」`}
          </p>

          <p className="text-xs text-slate-400">
            呢頁逐筆睇呢個月有現金出入嘅帳目；現金同銀行之間轉帳唔會當成收入或支出。
          </p>
        </div>
      ) : null}
    </section>
  );
}
