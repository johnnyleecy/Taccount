"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import {
  entryStatusLabel,
  formatDate,
  formatMoney,
  friendlyError,
} from "@/lib/display";

type VoidTarget = {
  id: string;
  entryNo: number;
  date: string;
  description: string;
  amount: string;
};

export function DashboardOverview({ isAdmin = false }: { isAdmin?: boolean }) {
  const period = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const utils = trpc.useUtils();
  const tb = trpc.ledger.trialBalance.useQuery({ period });
  const entries = trpc.journal.list.useQuery({ page: 1, pageSize: 5 });
  const verify = trpc.ledger.verifyChain.useQuery(undefined, { refetchInterval: 0 });
  const voidMutation = trpc.journal.void.useMutation();
  const [voidTarget, setVoidTarget] = useState<VoidTarget | null>(null);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function confirmVoid() {
    if (!voidTarget) return;
    setVoidError(null);
    try {
      await voidMutation.mutateAsync({ entryId: voidTarget.id });
      const no = String(voidTarget.entryNo).padStart(3, "0");
      setVoidTarget(null);
      setSuccessMsg(`✅ 已作廢帳目 #${no}，帳目總數同防改檢查已更新。`);
      await Promise.all([
        utils.journal.list.invalidate(),
        utils.ledger.trialBalance.invalidate(),
        utils.ledger.verifyChain.invalidate(),
      ]);
    } catch (e) {
      setVoidError(friendlyError(e));
    }
  }

  const recent = entries.data?.entries[0];
  const totalEntries = entries.data?.total ?? 0;

  return (
    <div className="space-y-5">
      {/* Page header：每頁唯一 Primary = 記一筆帳 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">claudecode_account Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">公司概覽 · 期間 {period}</p>
        </div>
        <ButtonLink
          href="/dashboard/entries/new"
          variant="primary"
          aria-label="記一筆帳（新增分錄）"
          icon={<Icon name="plus" size={16} />}
        >
          記一筆帳
        </ButtonLink>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>帳目總數</span>
            <InfoTip text="公司所有帳目加埋嘅總數；借方（錢去邊）同貸方（錢從邊嚟）一定要相等。" />
          </div>
          {tb.isLoading ? (
            <p className="mt-2 text-sm text-slate-400">載入中…</p>
          ) : tb.data ? (
            <>
              <p className="mt-2 text-base font-semibold text-slate-900">
                {formatMoney(tb.data.totalDebit)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                借方（錢去邊）{formatMoney(tb.data.totalDebit)} ＝ 貸方（錢從邊嚟）
                {formatMoney(tb.data.totalCredit)}
              </p>
              <span
                className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${
                  tb.data.balanced ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
                }`}
              >
                <Icon name={tb.data.balanced ? "check" : "alert"} size={12} />
                {tb.data.balanced ? "左右對數（借＝貸）" : "左右唔對數"}
              </span>
            </>
          ) : null}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>帳目防改檢查</span>
            <InfoTip text="逐筆重新核對防改紀錄，確認帳目冇被人喺後台改過。" />
          </div>
          {verify.isLoading ? (
            <p className="mt-2 text-sm text-slate-400">檢查中…</p>
          ) : verify.data ? (
            <>
              <p className="mt-2 text-base font-semibold text-slate-900">
                {verify.data.ok
                  ? `${verify.data.checked} 筆紀錄，暫時冇發現被人改過`
                  : `發現 ${verify.data.broken.length} 處帳目可能被人改過`}
              </p>
              <span
                className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${
                  verify.data.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
                }`}
              >
                <Icon name={verify.data.ok ? "check" : "alert"} size={12} />
                {verify.data.ok ? "通過" : "需要檢查"}
              </span>
            </>
          ) : null}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">最近一筆帳</p>
          {entries.isLoading ? (
            <p className="mt-2 text-sm text-slate-400">載入中…</p>
          ) : recent ? (
            <>
              <p className="mt-2 truncate text-base font-semibold text-slate-900">
                #{String(recent.entryNo).padStart(3, "0")} {recent.description}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {formatDate(recent.entryDate)} ·{" "}
                {formatMoney(recent.lines.reduce((s, l) => s + Number(l.debit), 0))}
              </p>
              <span
                className={`mt-2 inline-flex items-center rounded-full px-2 py-0.5 text-xs ${
                  recent.status === "VOID" ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-700"
                }`}
              >
                {entryStatusLabel(recent.status)}
              </span>
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-500">仲未有帳目紀錄。</p>
          )}
        </section>
      </div>

      {entries.data && <OnboardingChecklist hasEntries={totalEntries > 0} />}

      {successMsg && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-700"
        >
          <span>{successMsg}</span>
          <Link href="/dashboard/entries" className="font-medium underline">
            睇帳目紀錄
          </Link>
        </div>
      )}

      {/* 最近帳目 table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <h2 className="font-semibold text-slate-900">最近帳目</h2>
          <ButtonLink
            href="/dashboard/entries"
            variant="secondary"
            size="sm"
            icon={<Icon name="list" size={14} />}
          >
            睇全部帳目紀錄
          </ButtonLink>
        </div>
        {entries.data && entries.data.entries.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  <th className="px-4 py-2.5 sm:px-5">編號</th>
                  <th className="px-3 py-2.5">日期</th>
                  <th className="px-3 py-2.5">做乜</th>
                  <th className="px-3 py-2.5 text-right">金額</th>
                  <th className="px-3 py-2.5">狀態</th>
                  <th className="px-3 py-2.5">操作</th>
                </tr>
              </thead>
              <tbody>
                {entries.data.entries.map((e) => {
                  const amount = formatMoney(e.lines.reduce((s, l) => s + Number(l.debit), 0));
                  const date = formatDate(e.entryDate);
                  return (
                    <tr key={e.id} className="border-b border-slate-100 last:border-b-0">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600 sm:px-5">
                        #{String(e.entryNo).padStart(3, "0")}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">{date}</td>
                      <td className="min-w-48 px-3 py-3 text-slate-800">
                        {e.description}
                        {e.status === "VOID" && (
                          <span className="ml-2 rounded border border-red-200 px-1 text-xs text-red-600">
                            已作廢
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-medium text-slate-900">
                        {amount}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${
                            e.status === "VOID"
                              ? "bg-red-50 text-red-700"
                              : "bg-green-50 text-green-700"
                          }`}
                        >
                          {e.status !== "VOID" && <Icon name="check" size={12} />}
                          {entryStatusLabel(e.status)}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ButtonLink
                            href="/dashboard/entries"
                            variant="ghost"
                            size="sm"
                            icon={<Icon name="eye" size={14} />}
                          >
                            睇明細
                          </ButtonLink>
                          {isAdmin && e.status !== "VOID" && (
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={voidMutation.isPending}
                              icon={<Icon name="trash" size={14} />}
                              onClick={() =>
                                setVoidTarget({
                                  id: e.id,
                                  entryNo: e.entryNo,
                                  date,
                                  description: e.description,
                                  amount,
                                })
                              }
                            >
                              作廢呢筆帳
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : entries.isLoading ? (
          <p className="px-5 py-6 text-sm text-slate-400">載入中…</p>
        ) : (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            仲未有帳目紀錄。撳上面「記一筆帳」開始入第一筆。
          </div>
        )}
      </section>

      {voidError && <p className="text-sm text-red-600">{voidError}</p>}

      <ConfirmDialog
        open={voidTarget !== null}
        title={`作廢呢筆帳 #${String(voidTarget?.entryNo ?? 0).padStart(3, "0")}？`}
        caption="作廢後唔可以喺畫面還原"
        confirmLabel="確認作廢呢筆帳"
        loading={voidMutation.isPending}
        onConfirm={confirmVoid}
        onCancel={() => {
          if (!voidMutation.isPending) {
            setVoidTarget(null);
            setVoidError(null);
          }
        }}
        consequence={
          "帳目狀態會改為「已作廢」，月結數字會即時扣返\n原本嘅防改紀錄會保留（歷史唔會改），但呢筆帳唔可以再還原"
        }
      >
        {voidTarget && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">
                #{String(voidTarget.entryNo).padStart(3, "0")}
              </span>
              <span className="text-slate-500">{voidTarget.date}</span>
              <span className="ml-auto font-semibold text-slate-900">{voidTarget.amount}</span>
            </div>
            <p className="text-slate-600">{voidTarget.description}</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
