/**
 * 會計術語白話 tooltip（hover / focus 顯示）。
 * 用喺「過帳」「防竄改校驗」「快照」等外人未必識嘅字眼隔籬。
 */
import { Icon } from "@/components/icons";

export function InfoTip({
  text,
  label = "解釋",
}: {
  text: string;
  label?: string;
}) {
  return (
    <span className="group relative inline-flex align-middle">
      <span
        tabIndex={0}
        role="note"
        aria-label={text}
        title={text}
        className="inline-flex cursor-help items-center rounded-full text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <Icon name="info" size={14} />
      </span>
      <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 hidden w-max max-w-xs -translate-x-1/2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs leading-relaxed text-white shadow-lg group-hover:block group-focus-within:block">
        <span className="sr-only">{label}：</span>
        {text}
      </span>
    </span>
  );
}
