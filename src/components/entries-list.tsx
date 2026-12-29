"use client";

import { Fragment, useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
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

export function EntriesList({ isAdmin }: { isAdmin: boolean }) {
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const q = trpc.journal.list.useQuery({ page, pageSize });
  const voidMutation = trpc.journal.void.useMutation();
  const utils = trpc.useUtils();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<VoidTarget | null>(null);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (q.isLoading) return <p className="text-slate-500 text-sm">載入中…</p>;
  if (q.error) return <p className="text-red-600 text-sm">{friendlyError(q.error)}</p>;
  if (!q.data) return null;

  const { entries, total } = q.data;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  async function confirmVoid() {
    if (!voidTarget) return;
    setVoidError(null);
    try {
      await voidMutation.mutateAsync({ entryId: voidTarget.id });
      const no = String(voidTarget.entryNo).padStart(3, "0");
      setVoidTarget(null);
      setSuccessMsg(`✅ 已作廢帳目 #${no}，帳目總數同防改檢查已更新。`);
      await Promise.all([
        q.refetch(),
        utils.ledger.trialBalance.invalidate(),
        utils.ledger.verifyChain.invalidate(),
      ]);
    } catch (e) {
      setVoidError(friendlyError(e));
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">共 {total} 筆帳目，每筆都有防改紀錄。</p>
      {successMsg && (
        <p
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-700"
        >
          {successMsg}
        </p>
      )}
      {voidError && <p className="text-sm text-red-600">{voidError}</p>}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
                <th className="py-2.5 px-4">編號</th>
                <th className="py-2.5 px-4">日期</th>
                <th className="py-2.5 px-4">做乜</th>
                <th className="py-2.5 px-4 text-right">金額</th>
                <th className="py-2.5 px-4">狀態</th>
                <th className="py-2.5 px-4">建立者</th>
                <th className="py-2.5 px-4">
                  <span className="inline-flex items-center gap-1">
                    防改紀錄
                    <InfoTip text="每筆帳都有一串防改紀錄碼，同上一筆扣埋一齊；改咗任何一筆，防改檢查就會發現。" />
                  </span>
                </th>
                <th className="py-2.5 px-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                    <p>仲未有帳目紀錄。</p>
                    <div className="mt-3">
                      <ButtonLink href="/dashboard/entries/new" variant="primary" size="sm" icon={<Icon name="plus" size={14} />}>
                        記一筆帳
                      </ButtonLink>
                    </div>
                  </td>
                </tr>
              ) : (
                entries.map((e) => {
                  const amount = formatMoney(
                    e.lines.reduce((s, l) => s + Number(l.debit), 0),
                  );
                  const date = formatDate(e.entryDate);
                  return (
                    <Fragment key={e.id}>
                      <tr className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono">{String(e.entryNo).padStart(3, "0")}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap">{date}</td>
                        <td className="py-2.5 px-4">{e.description}</td>
                        <td className="py-2.5 px-4 text-right font-mono">{amount}</td>
                        <td className="py-2.5 px-4">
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
                        <td className="py-2.5 px-4 text-slate-500">{e.createdBy.name ?? e.createdBy.email}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{e.hash.slice(0, 12)}…</td>
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Icon name={expanded === e.id ? "chevronDown" : "eye"} size={14} />}
                              onClick={() => setExpanded(expanded === e.id ? null : e.id)}
                            >
                              {expanded === e.id ? "收起明細" : "睇明細"}
                            </Button>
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
                      {expanded === e.id && (
                        <tr className="bg-slate-50">
                          <td colSpan={8} className="px-6 py-3">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-slate-500 border-b border-slate-200">
                                  <th className="py-1 w-24">科目編號</th>
                                  <th className="py-1 w-48">會計科目</th>
                                  <th className="py-1 text-right w-40">借方（錢去邊）</th>
                                  <th className="py-1 text-right w-40">貸方（錢從邊嚟）</th>
                                </tr>
                              </thead>
                              <tbody>
                                {e.lines.map((l) => (
                                  <tr key={l.id} className="border-b border-slate-100">
                                    <td className="py-1 w-24 font-mono">{l.accountCode}</td>
                                    <td className="py-1 w-48">{l.account.name}</td>
                                    <td className="py-1 text-right w-40 font-mono">
                                      {Number(l.debit) > 0 ? formatMoney(l.debit) : ""}
                                    </td>
                                    <td className="py-1 text-right w-40 font-mono">
                                      {Number(l.credit) > 0 ? formatMoney(l.credit) : ""}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <p className="mt-2 font-mono text-[10px] text-slate-400 break-all">
                              上一筆防改碼：{e.prevHash} → 本筆防改碼：{e.hash}
                            </p>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          icon={<Icon name="chevronLeft" size={14} />}
          onClick={() => setPage((p) => p - 1)}
        >
          上一頁
        </Button>
        <span className="text-slate-500">
          第 {page} / {pages} 頁
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= pages}
          onClick={() => setPage((p) => p + 1)}
        >
          下一頁
          <Icon name="chevronRight" size={14} />
        </Button>
      </div>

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
