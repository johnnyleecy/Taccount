"use client";

import { useState } from "react";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { formatDate, friendlyError } from "@/lib/display";

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: "已生效", className: "text-green-700 bg-green-50 border-green-200" },
  PAST_DUE: { label: "付款失敗／逾期", className: "text-red-700 bg-red-50 border-red-200" },
  CANCELED: { label: "已取消", className: "text-amber-700 bg-amber-50 border-amber-200" },
  INACTIVE: { label: "未訂閱", className: "text-red-700 bg-red-50 border-red-200" },
};

/** 訂閱與付款（以公司為收費單位，OWNER 付款；Stripe 金鑰未設定時顯示提示） */
export function BillingManager() {
  const q = trpc.company.billingStatus.useQuery();
  const [busy, setBusy] = useState<"checkout" | "portal" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function openSession(kind: "checkout" | "portal") {
    setError(null);
    setBusy(kind);
    try {
      const res = await fetch(`/api/stripe/${kind}`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setError(friendlyError(body.message ?? "操作失敗"));
        return;
      }
      window.location.href = body.url;
    } catch {
      setError("網路錯誤，請重試");
    } finally {
      setBusy(null);
    }
  }

  if (q.isLoading) return <p className="text-sm text-slate-500">載入中…</p>;
  if (q.error) return <p className="text-sm text-red-600">{friendlyError(q.error)}</p>;
  if (!q.data) return null;

  const s = STATUS_LABEL[q.data.subscriptionStatus] ?? STATUS_LABEL.INACTIVE;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 max-w-xl">
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-600">公司</span>
        <span className="text-sm font-medium">{q.data.companyName}</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-600">訂閱狀態</span>
        <span className={`text-sm rounded-lg px-3 py-1 border font-medium ${s.className}`}>
          {s.label}
        </span>
      </div>
      {q.data.currentPeriodEnd && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-600">本期帳單到期日</span>
          <span className="text-sm font-mono">
            {formatDate(q.data.currentPeriodEnd)}
          </span>
        </div>
      )}

      {q.data.subscriptionStatus !== "ACTIVE" && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          付款未生效期間，除咗老闆之外，其他同事都無法登入。
        </p>
      )}

      {q.data.isOwner && (
        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          <Button
            variant="primary"
            loading={busy === "checkout"}
            disabled={busy !== null || !q.data.priceConfigured}
            title={!q.data.priceConfigured ? "系統未設定付款計劃，暫時未能付款" : undefined}
            icon={<Icon name="card" size={16} />}
            onClick={() => openSession("checkout")}
          >
            {busy === "checkout"
              ? "處理中…"
              : q.data.subscriptionStatus === "ACTIVE"
                ? "更新付款方式"
                : "開始訂閱"}
          </Button>
          {q.data.subscriptionStatus === "ACTIVE" && (
            <Button
              variant="secondary"
              loading={busy === "portal"}
              disabled={busy !== null || !q.data.priceConfigured}
              title={!q.data.priceConfigured ? "系統未設定付款計劃，暫時未能付款" : undefined}
              onClick={() => openSession("portal")}
            >
              {busy === "portal" ? "處理中…" : "管理付款同帳單"}
            </Button>
          )}
        </div>
      )}

      {!q.data.priceConfigured && (
        <p className="text-xs text-slate-500">
          系統未設定付款功能（Stripe），暫時未能付款，請聯絡管理員。
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
