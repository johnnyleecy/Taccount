"use client";

import { useRouter } from "next/navigation";
import { trpc } from "@/lib/trpc/client";
import { Icon } from "@/components/icons";
import { roleLabel } from "@/lib/display";

export function CompanySelector() {
  const router = useRouter();
  const q = trpc.company.list.useQuery();

  async function pick(companyId: string) {
    const res = await fetch("/api/company/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyId }),
    });
    if (res.ok) {
      router.push("/dashboard");
      router.refresh();
    }
  }

  if (q.isLoading) return <p className="text-slate-500 text-sm">載入中…</p>;

  const companies = q.data ?? [];
  if (companies.length === 0) {
    return (
      <p className="text-slate-600 text-sm">
        你仲未加入任何公司，請聯絡管理員邀請你。
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {companies.map((c) => (
        <li key={c.companyId}>
          <button
            type="button"
            onClick={() => pick(c.companyId)}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-left transition-colors hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <span className="min-w-0">
              <span className="block font-semibold text-slate-900">{c.name}</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                {c.code} · 角色：{roleLabel(c.role)}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-blue-600">
              進入公司
              <Icon name="chevronRight" size={16} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
