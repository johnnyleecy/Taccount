"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/display";

export type ShellCompany = { companyId: string; name: string; code: string; role: string };

type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  /** "admin" = ADMIN/OWNER；"invite" = 只限 ADMIN */
  require?: "admin" | "invite";
  /** /dashboard 要 exact match；/dashboard/entries 唔好食埋 /entries/new */
  exact?: boolean;
  excludePrefix?: string;
};

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "每日記帳",
    items: [
      { href: "/dashboard", label: "公司概覽", icon: "dashboard", exact: true },
      { href: "/dashboard/entries/new", label: "記一筆帳", icon: "plus" },
      { href: "/dashboard/entries", label: "帳目紀錄", icon: "list", excludePrefix: "/dashboard/entries/new" },
      { href: "/dashboard/drafts", label: "未入帳草稿（只存呢部機）", icon: "pen" },
    ],
  },
  {
    title: "睇報告同核對",
    items: [
      { href: "/dashboard/ledger", label: "帳目總數對唔對", icon: "table" },
      { href: "/dashboard/reports", label: "報告", icon: "chart" },
      { href: "/dashboard/verify", label: "帳目防改檢查", icon: "shield" },
    ],
  },
  {
    title: "公司設定",
    items: [
      { href: "/dashboard/admin/users", label: "同事帳號", icon: "users", require: "admin" },
      { href: "/dashboard/admin/invites", label: "邀請同事", icon: "mail", require: "invite" },
      { href: "/dashboard/admin/audit", label: "操作紀錄", icon: "clipboard", require: "admin" },
      { href: "/dashboard/settings/billing", label: "付款與訂閱", icon: "card" },
      { href: "/dashboard/settings/mfa", label: "登入雙重認證", icon: "key" },
    ],
  },
];

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  if (item.excludePrefix && pathname.startsWith(item.excludePrefix)) return false;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function Shell({
  children,
  userName,
  userEmail,
  companies,
  activeCompanyId,
  activeRole,
  billingBlocked,
  signOutAction,
}: {
  children: React.ReactNode;
  userName?: string | null;
  userEmail?: string | null;
  companies: ShellCompany[];
  activeCompanyId: string | null;
  activeRole: string | null;
  billingBlocked: boolean;
  signOutAction: () => Promise<void>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [switching, setSwitching] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  // 轉頁後路徑唔同 → drawer 自動收埋（唔使 setState in effect）
  const drawerVisible = mobileOpen && drawerPath === pathname;
  function openDrawer() {
    setDrawerPath(pathname);
    setMobileOpen(true);
  }
  const isAdmin = activeRole === "ADMIN" || activeRole === "OWNER";
  // OWNER 無邀請功能（邀請僅 ADMIN）
  const canInvite = activeRole === "ADMIN";
  const onBillingPage = pathname.startsWith("/dashboard/settings/billing");

  // 未付費 OWNER 只能停留在付款頁
  useEffect(() => {
    if (billingBlocked && !onBillingPage) {
      router.replace("/dashboard/settings/billing");
    }
  }, [billingBlocked, onBillingPage, router]);

  async function switchCompany(companyId: string) {
    if (!companyId || companyId === activeCompanyId) return;
    setSwitching(true);
    try {
      await fetch("/api/company/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId }),
      });
      router.refresh();
    } finally {
      setSwitching(false);
    }
  }

  function lockedReason(item: NavItem): string {
    if (item.require === "invite" && activeRole === "OWNER") {
      return "只有管理員（ADMIN）可以邀請同事；老闆帳號唔可以發邀請";
    }
    return "只有老闆或管理員可以用呢個功能";
  }

  function canSee(item: NavItem): boolean {
    if (!item.require) return true;
    if (item.require === "admin") return isAdmin;
    return canInvite;
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center gap-2.5 px-1">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
          T
        </span>
        <div className="min-w-0">
          <div className="font-semibold leading-tight text-slate-900">TAccount_J</div>
          <div className="truncate text-[11px] text-slate-500">claudecode_account Dashboard</div>
        </div>
      </div>

      {activeCompanyId && (
        <label className="block">
          <span className="sr-only">切換公司</span>
          <div className="relative">
            <select
              value={activeCompanyId}
              disabled={switching}
              onChange={(e) => switchCompany(e.target.value)}
              aria-label="切換公司"
              className="w-full appearance-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 pr-8 text-xs text-slate-800 disabled:opacity-60"
            >
              {companies.map((c) => (
                <option key={c.companyId} value={c.companyId}>
                  {c.name}（{roleLabel(c.role)}）
                </option>
              ))}
            </select>
            <Icon
              name="chevronDown"
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
          </div>
        </label>
      )}

      <nav aria-label="主導覽" className="flex-1 space-y-4 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
              {group.title}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item);
                if (!canSee(item)) {
                  return (
                    <li key={item.href}>
                      <span
                        title={lockedReason(item)}
                        aria-disabled="true"
                        className="flex cursor-not-allowed items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-400"
                      >
                        <Icon name={item.icon} size={16} className="text-slate-300" />
                        <span className="flex-1">{item.label}</span>
                        <Icon name="lock" size={14} className="text-slate-300" />
                      </span>
                    </li>
                  );
                }
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                        active
                          ? "bg-blue-50 font-medium text-blue-700"
                          : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      }`}
                    >
                      <Icon
                        name={item.icon}
                        size={16}
                        className={active ? "text-blue-600" : "text-slate-400"}
                      />
                      <span className="flex-1">{item.label}</span>
                      {active && <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-2 border-t border-slate-200 pt-3">
        <div className="flex items-center gap-2 px-1">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-medium text-slate-600">
            {(userName ?? userEmail ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] text-slate-700" title={userEmail ?? undefined}>
              {userName ?? userEmail}
            </div>
            {activeRole && (
              <div className="text-[11px] text-slate-400">{roleLabel(activeRole)}</div>
            )}
          </div>
        </div>
        <form action={signOutAction}>
          <Button
            type="submit"
            variant="ghost"
            icon={<Icon name="logout" size={16} />}
            className="w-full justify-start"
          >
            登出帳號
          </Button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100 lg:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-3 lg:block">
        {sidebar}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-2.5 lg:hidden">
        <Button
          variant="ghost"
          size="sm"
          aria-label="開啟導覽選單"
          onClick={openDrawer}
          icon={<Icon name="menu" size={20} />}
          className="px-2"
        >
          <span className="sr-only">選單</span>
        </Button>
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
            T
          </span>
          <span className="truncate font-semibold text-slate-900">TAccount_J</span>
        </div>
        <span className="w-10" aria-hidden="true" />
      </header>

      {/* Mobile drawer */}
      {drawerVisible && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="導覽選單">
          <button
            type="button"
            aria-label="關閉導覽選單"
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto bg-white p-3 shadow-xl">
            <div className="mb-2 flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                aria-label="關閉導覽選單"
                onClick={() => setMobileOpen(false)}
                icon={<Icon name="x" size={18} />}
                className="px-2"
              >
                <span className="sr-only">關閉</span>
              </Button>
            </div>
            {sidebar}
          </div>
        </div>
      )}

      <div className="min-w-0 flex-1">
        {billingBlocked && (
          <div className="bg-red-600 text-white">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 text-sm">
              <span>⚠ 公司付款未生效，同事暫時無法登入。完成付款後會立即恢復。</span>
              <Link
                href="/dashboard/settings/billing"
                className="shrink-0 rounded-lg bg-white px-3 py-1 font-medium text-red-700 hover:bg-red-50"
              >
                前往付款
              </Link>
            </div>
          </div>
        )}
        <main className="mx-auto w-full max-w-7xl px-4 py-5 pb-24 sm:px-6 sm:py-6 lg:pb-6">
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="手機主導覽"
        className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-slate-200 bg-white px-2 py-1 lg:hidden"
      >
        {[
          { href: "/dashboard", label: "主頁", icon: "dashboard" as IconName, active: pathname === "/dashboard" },
          {
            href: "/dashboard/entries",
            label: "帳目",
            icon: "list" as IconName,
            active: pathname.startsWith("/dashboard/entries") || pathname.startsWith("/dashboard/drafts"),
          },
          {
            href: "/dashboard/reports",
            label: "報告",
            icon: "chart" as IconName,
            active:
              pathname.startsWith("/dashboard/reports") ||
              pathname.startsWith("/dashboard/ledger") ||
              pathname.startsWith("/dashboard/verify"),
          },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[11px] ${
              item.active ? "font-medium text-blue-700" : "text-slate-500"
            }`}
          >
            <Icon name={item.icon} size={18} className={item.active ? "text-blue-600" : "text-slate-400"} />
            {item.label}
          </Link>
        ))}
        <button
          type="button"
          onClick={openDrawer}
          className="flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[11px] text-slate-500"
        >
          <Icon name="users" size={18} className="text-slate-400" />
          設定
        </button>
      </nav>
    </div>
  );
}
