"use client";

import { Icon } from "@/components/icons";
import { ButtonLink } from "@/components/ui/button";
import { useOnboardingState } from "@/lib/onboarding";

/**
 * 新手 3 步 checklist：完成咗嘅步驟自動打勾；全部完成後自動消失。
 * 冇「歡迎」字眼，只列步驟。
 */
export function OnboardingChecklist({ hasEntries }: { hasEntries: boolean }) {
  const state = useOnboardingState();

  const steps = [
    {
      key: "entry",
      title: "記第一筆帳",
      description: "例如：銀行收到客戶 $1,000",
      done: hasEntries,
      href: "/dashboard/entries/new",
      action: "記一筆帳",
      icon: "plus" as const,
    },
    {
      key: "report",
      title: "睇公司賺幾多",
      description: "打開報告，睇收入、支出同賺蝕",
      done: state.reportViewed,
      href: "/dashboard/reports",
      action: "睇報告",
      icon: "chart" as const,
    },
    {
      key: "verify",
      title: "確認帳目有冇被人改過",
      description: "逐筆重新核對防改紀錄",
      done: state.verifyRan,
      href: "/dashboard/verify",
      action: "做防改檢查",
      icon: "shield" as const,
    },
  ];

  if (steps.every((s) => s.done)) return null;

  return (
    <section
      data-testid="onboarding-checklist"
      className="rounded-xl border border-blue-200 bg-white p-4 sm:p-5"
    >
      <h2 className="text-sm font-semibold text-slate-900">3 步完成設定</h2>
      <ol className="mt-3 grid gap-3 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.key}
            data-testid={`checklist-${step.key}`}
            data-done={step.done ? "true" : "false"}
            className={`flex flex-col justify-between gap-3 rounded-lg border p-3 ${
              step.done
                ? "border-green-200 bg-green-50/60"
                : "border-slate-200 bg-slate-50/60"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  step.done
                    ? "bg-green-600 text-white"
                    : "bg-white text-slate-600 border border-slate-300"
                }`}
              >
                {step.done ? <Icon name="check" size={14} /> : index + 1}
              </span>
              <div className="min-w-0">
                <p
                  className={`text-sm font-medium ${
                    step.done ? "text-green-800" : "text-slate-900"
                  }`}
                >
                  {step.title}
                  {step.done && (
                    <span className="ml-1.5 text-xs font-normal text-green-700">已完成</span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{step.description}</p>
              </div>
            </div>
            {!step.done && (
              <div>
                <ButtonLink
                  href={step.href}
                  variant="secondary"
                  size="sm"
                  icon={<Icon name={step.icon} size={14} />}
                >
                  {step.action}
                </ButtonLink>
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
