"use client";

/**
 * Admin 邀請管理（鐵律：無公開註冊，僅 ADMIN 可發邀請；OWNER 無邀請功能）
 * 邀請連結只顯示一次：token 在 DB 只存 SHA-256 hash，無法事後重建。
 */
import { useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime, friendlyError, roleLabel } from "@/lib/display";

const ROLES = [
  { value: "ACCOUNTANT", label: "會計（可以記帳）" },
  { value: "ADMIN", label: "管理員（可以管理同事同邀請）" },
  { value: "VIEWER", label: "只可睇（唔可以改帳）" },
  { value: "OWNER", label: "老闆・管理員" },
];

export function InvitesManager() {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("ACCOUNTANT");
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const listQ = trpc.invite.list.useQuery();
  const createM = trpc.invite.create.useMutation();

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await createM.mutateAsync({ email, role: role as never });
      setCreatedLink(r.link);
      setEmail("");
      listQ.refetch();
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={create} className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <h2 className="font-semibold">建立同事邀請</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1">電郵</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="new-user@company.com"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">對方角色（可以用乜）</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button
          type="submit"
          variant="primary"
          loading={createM.isPending}
          icon={<Icon name="mail" size={16} />}
        >
          建立邀請連結（7 日內有效）
        </Button>
        {createdLink && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 space-y-2" role="status">
            <p className="text-sm font-medium text-amber-800">
              ✅ 已建立邀請連結。⚠️ 呢條連結只會顯示一次，請即刻複製俾對方：
            </p>
            <p className="font-mono text-xs break-all bg-white rounded p-2 border border-amber-200">
              {typeof window !== "undefined" ? `${window.location.origin}${createdLink}` : createdLink}
            </p>
          </div>
        )}
      </form>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <h2 className="font-semibold px-6 pt-5">已發出嘅邀請</h2>
        <table className="w-full text-sm mt-3">
          <thead>
            <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
              <th className="py-2 px-6">電郵</th>
              <th className="py-2 px-4">角色</th>
              <th className="py-2 px-4">邀請人</th>
              <th className="py-2 px-4">建立時間</th>
              <th className="py-2 px-4">有效至</th>
              <th className="py-2 px-4">狀態</th>
            </tr>
          </thead>
          <tbody>
            {(listQ.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 px-6 text-center text-slate-500">
                  仲未發出過邀請。
                </td>
              </tr>
            ) : (
              (listQ.data ?? []).map((inv) => (
                <tr key={inv.id} className="border-b border-slate-100">
                  <td className="py-2 px-6">{inv.email}</td>
                  <td className="py-2 px-4">{roleLabel(inv.role)}</td>
                  <td className="py-2 px-4 text-slate-500">{inv.inviter.name ?? inv.inviter.email}</td>
                  <td className="py-2 px-4 text-slate-500">{formatDateTime(inv.createdAt)}</td>
                  <td className="py-2 px-4 text-slate-500">{formatDate(inv.expiresAt)}</td>
                  <td className="py-2 px-4">
                    {inv.acceptedAt ? (
                      <span className="text-green-600">已接受邀請</span>
                    ) : inv.expiresAt.getTime() < now ? (
                      <span className="text-red-500">已過期</span>
                    ) : (
                      <span className="text-amber-600">等對方接受</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
