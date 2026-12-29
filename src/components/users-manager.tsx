"use client";

import { useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { roleLabel, friendlyError } from "@/lib/display";

/** 用戶管理：凍結／解凍公司成員（凍結者無法登入，即時生效） */
export function UsersManager() {
  const q = trpc.user.listMembers.useQuery();
  const setFrozenM = trpc.user.setFrozen.useMutation();
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [target, setTarget] = useState<{ userId: string; email: string; frozen: boolean } | null>(null);

  async function confirmToggle() {
    if (!target) return;
    setError(null);
    setSuccessMsg(null);
    try {
      await setFrozenM.mutateAsync({ userId: target.userId, frozen: target.frozen });
      setSuccessMsg(
        target.frozen
          ? `✅ 已凍結 ${target.email}，對方會即刻無法登入。`
          : `✅ 已解凍 ${target.email}，對方可以再次登入。`,
      );
      setTarget(null);
      q.refetch();
    } catch (e) {
      setError(friendlyError(e));
      setTarget(null);
    }
  }

  if (q.isLoading) return <p className="text-sm text-slate-500">載入中…</p>;
  if (q.error) return <p className="text-sm text-red-600">{friendlyError(q.error)}</p>;

  const rows = q.data ?? [];

  return (
    <div className="space-y-4">
      {successMsg && (
        <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-700">
          {successMsg}
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
              <th className="py-2 px-6">電郵</th>
              <th className="py-2 px-4">姓名</th>
              <th className="py-2 px-4">角色</th>
              <th className="py-2 px-4">狀態</th>
              <th className="py-2 px-4 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.userId} className="border-b border-slate-100">
                <td className="py-2 px-6">{m.email}</td>
                <td className="py-2 px-4 text-slate-500">{m.name ?? "—"}</td>
                <td className="py-2 px-4">{roleLabel(m.role)}</td>
                <td className="py-2 px-4">
                  {m.isFrozen ? (
                    <span className="text-xs text-red-600 border border-red-200 rounded px-1.5 py-0.5">
                      已凍結
                    </span>
                  ) : (
                    <span className="text-xs text-green-600 border border-green-200 rounded px-1.5 py-0.5">
                      正常
                    </span>
                  )}
                </td>
                <td className="py-2 px-4 text-right">
                  <Button
                    variant={m.isFrozen ? "secondary" : "danger"}
                    size="sm"
                    disabled={setFrozenM.isPending}
                    icon={<Icon name={m.isFrozen ? "check" : "lock"} size={14} />}
                    onClick={() => setTarget({ userId: m.userId, email: m.email, frozen: !m.isFrozen })}
                  >
                    {m.isFrozen ? "解凍帳號" : "凍結帳號"}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400">
        凍結後對方會即刻無法登入（包括已登入嘅裝置）；唔可以凍結自己，管理員唔可以凍結老闆。
      </p>

      <ConfirmDialog
        open={target !== null}
        title={target?.frozen ? `凍結帳號 ${target.email}？` : `解凍帳號 ${target?.email}？`}
        caption={target?.frozen ? "凍結後會即刻生效" : "解凍後對方可以再次登入"}
        confirmLabel={target?.frozen ? "確認凍結帳號" : "確認解凍帳號"}
        confirmVariant={target?.frozen ? "dangerSolid" : "primary"}
        loading={setFrozenM.isPending}
        onConfirm={confirmToggle}
        onCancel={() => {
          if (!setFrozenM.isPending) setTarget(null);
        }}
        consequence={
          target?.frozen
            ? "對方會即刻無法登入（包括已登入嘅裝置）\n之後可以喺呢頁解凍返"
            : undefined
        }
      >
        {target && <p className="text-slate-700">電郵：{target.email}</p>}
      </ConfirmDialog>
    </div>
  );
}
