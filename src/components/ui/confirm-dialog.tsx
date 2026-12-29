"use client";

/**
 * 破壞性操作確認 Modal（對應 Figma「04 · Danger Confirm Modal」）
 * 取代瀏覽器 confirm()：講清楚對象、後果、可唔可以還原，再要撳明確嘅動詞 button。
 */
import { useEffect, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Button, type ButtonVariant } from "@/components/ui/button";

export function ConfirmDialog({
  open,
  title,
  caption = "請確認後先繼續",
  children,
  consequence,
  confirmLabel,
  cancelLabel = "取消",
  confirmVariant = "dangerSolid",
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  caption?: string;
  children?: ReactNode;
  consequence?: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirmVariant?: ButtonVariant;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 shadow-xl space-y-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Icon name="alert" size={20} />
          </span>
          <div className="min-w-0">
            <h2 id="confirm-dialog-title" className="text-lg font-bold text-slate-900 break-words">
              {title}
            </h2>
            <p className="text-xs text-slate-500">{caption}</p>
          </div>
        </div>

        {children ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm space-y-1.5">
            {children}
          </div>
        ) : null}

        {consequence ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 space-y-1">
            <p className="font-medium">會發生咩事</p>
            {consequence.split("\n").map((line) => (
              <p key={line}>• {line}</p>
            ))}
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={confirmVariant} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
