"use client";

/**
 * 草稿管理 — Local-First 中心：
 *  - 草稿只存本機 IndexedDB；「同步」時先 AES-GCM 加密再上雲（伺服器不可解）
 *  - 多裝置：換裝置登入後於此頁「同步」，即可拉回密文並以密碼派生金鑰解密
 */
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { getLocalDB } from "@/lib/db";
import { getDraftKey, type EncryptedPayload } from "@/lib/crypto";
import { syncDrafts } from "@/lib/draftSync";
import { vanillaTrpc } from "@/lib/trpc/vanilla";
import { Icon } from "@/components/icons";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatDateTime, friendlyError } from "@/lib/display";

export function DraftsManager() {
  const drafts = useLiveQuery(
    () =>
      getLocalDB()
        .drafts.filter((d) => d.deletedAt === null)
        .reverse()
        .sortBy("updatedAt"),
    [],
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; description: string } | null>(null);
  const keyUnlocked = !!getDraftKey();

  async function doSync() {
    if (!getDraftKey()) {
      setResult("⚠️ 登入金鑰未解鎖：請先登出再重新登入一次（金鑰由登入密碼產生）");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const r = await syncDrafts({
        pull: async () => {
          const rows = await vanillaTrpc.draft.pull.query();
          return rows.map((row) => ({
            ...row,
            payload: row.payload as never as EncryptedPayload,
          }));
        },
        push: async (d) => {
          await vanillaTrpc.draft.push.mutate(d);
        },
      });
      setResult(`✅ 同步完成：下載 ${r.pulled} 筆、上傳 ${r.pushed} 筆`);
    } catch (e) {
      setResult(`同步失敗：${friendlyError(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeDraft(id: string) {
    const db = getLocalDB();
    await db.drafts.update(id, { deletedAt: Date.now(), updatedAt: Date.now() });
    if (getDraftKey()) await doSync();
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-slate-900">呢部機嘅未入帳草稿</h2>
            <p className="text-xs text-slate-500 mt-1">
              草稿只會存喺呢個瀏覽器；撳同步時會先加密再備份到雲端，伺服器都睇唔到內容。
            </p>
          </div>
          <div className="flex items-center gap-3">
            {!keyUnlocked && (
              <span className="text-xs text-amber-600">
                ⚠️ 登入金鑰未解鎖（請重新登入一次）
              </span>
            )}
            <Button
              variant="primary"
              loading={busy}
              icon={<Icon name="send" size={16} />}
              onClick={doSync}
              title={keyUnlocked ? "加密後同步草稿到雲端備份" : "請重新登入以解鎖草稿備份"}
            >
              {busy ? "同步中…" : "同步草稿到雲端（加密）"}
            </Button>
          </div>
        </div>
        {result && (
          <p role="status" className="text-sm text-slate-600">
            {result}
          </p>
        )}
      </div>

      {!drafts || drafts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-sm text-slate-500 space-y-3">
          <p>未有未入帳草稿。去「記一筆帳」寫一筆，可以選擇先存做草稿。</p>
          <ButtonLink href="/dashboard/entries/new" variant="primary" size="sm" icon={<Icon name="plus" size={14} />}>
            記一筆帳
          </ButtonLink>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
                <th className="py-2 px-4">日期</th>
                <th className="py-2 px-4">做乜</th>
                <th className="py-2 px-4">明細行數</th>
                <th className="py-2 px-4">最後修改</th>
                <th className="py-2 px-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => (
                <tr key={d.id} className="border-b border-slate-100">
                  <td className="py-2 px-4">{d.entryDate}</td>
                  <td className="py-2 px-4">{d.description || "（未填做乜）"}</td>
                  <td className="py-2 px-4">{d.lines.length}</td>
                  <td className="py-2 px-4 text-slate-500">
                    {formatDateTime(d.updatedAt)}
                  </td>
                  <td className="py-2 px-4">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Link
                        href={`/dashboard/entries/new?draft=${d.id}`}
                        className={buttonClasses("ghost", "sm")}
                      >
                        <Icon name="pen" size={14} />
                        編輯草稿
                      </Link>
                      <Button
                        variant="danger"
                        size="sm"
                        icon={<Icon name="trash" size={14} />}
                        onClick={() =>
                          setDeleteTarget({ id: d.id, description: d.description || "（未填做乜）" })
                        }
                      >
                        刪除草稿
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="刪除草稿？"
        caption="刪除後喺畫面還原唔到"
        confirmLabel="確認刪除草稿"
        onConfirm={async () => {
          if (!deleteTarget) return;
          await removeDraft(deleteTarget.id);
          setDeleteTarget(null);
          setResult("✅ 已刪除草稿");
        }}
        onCancel={() => setDeleteTarget(null)}
        consequence={
          "草稿會由呢個瀏覽器移除（標記為已刪除）\n如果之前同步過，下次「同步草稿到雲端」會一併刪除雲端加密備份"
        }
      >
        {deleteTarget && (
          <>
            <p className="font-semibold text-slate-900">{deleteTarget.description}</p>
            <p className="text-xs text-slate-500">呢部機嘅草稿編號：{deleteTarget.id}</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
