"use client";

/**
 * 記一筆帳（新增分錄）表單 — Phase 3 Local-First 資料流：
 *  1. React Hook Form + Zod 本地驗證（格式 + 借貸平衡 Σ借=Σ貸）
 *  2. 「存草稿」→ IndexedDB（Dexie）→ AES-GCM 加密 → 雲端備份（伺服器不可解）
 *  3. 「確認入帳」→ tRPC Push → 伺服器二次覆核 → SHA-256 雜湊鏈寫入 → 快照更新
 *  UI 用白話主標 + 會計術語對照，方便行外人理解；唔改後端邏輯。
 */
import { useMemo, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import { trpc } from "@/lib/trpc/client";
import { getLocalDB, newDraftId, type Draft } from "@/lib/db";
import { getDraftKey, type EncryptedPayload } from "@/lib/crypto";
import { saveLocalDraft, markDraftPosted, syncDrafts } from "@/lib/draftSync";
import { vanillaTrpc } from "@/lib/trpc/vanilla";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { formatDateTime, formatMoney, friendlyError } from "@/lib/display";

const AMOUNT = /^\d{0,15}(\.\d{1,2})?$/;

function money2(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const formSchema = z
  .object({
    entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "請揀日期"),
    description: z.string().min(1, "請寫低呢筆帳係做乜"),
    lines: z
      .array(
        z.object({
          accountCode: z.string().min(2, "請揀呢筆錢關邊個會計科目"),
          debit: z.string().regex(AMOUNT, "金額格式唔啱，請輸入數字（例如 1000 或 1000.50）"),
          credit: z.string().regex(AMOUNT, "金額格式唔啱，請輸入數字（例如 1000 或 1000.50）"),
        }),
      )
      .min(2, "最少要有兩行：一行錢去邊、一行錢從邊嚟"),
  })
  .superRefine((val, ctx) => {
    let debit = 0;
    let credit = 0;
    for (const l of val.lines) {
      debit += Math.round(parseFloat(l.debit || "0") * 100);
      credit += Math.round(parseFloat(l.credit || "0") * 100);
      if (parseFloat(l.debit || "0") > 0 && parseFloat(l.credit || "0") > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "同一行唔可以同時填『錢去邊』同『錢從邊嚟』",
          path: ["lines", "root"],
        });
      }
    }
    if (debit !== credit) {
      const diff = Math.abs(debit - credit);
      const hint =
        debit > credit
          ? `仲爭 ${money2(diff)} 喺貸方（錢從邊嚟）`
          : `貸方多咗 ${money2(diff)}，請減少或者加返去借方（錢去邊）`;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `左右未對數：借方（錢去邊）${money2(debit)}、貸方（錢從邊嚟）${money2(credit)}，${hint}`,
        path: ["lines", "root"],
      });
    }
  });

type FormValues = z.infer<typeof formSchema>;

const TYPE_LABEL: Record<string, string> = {
  ASSET: "資產",
  LIABILITY: "負債",
  EQUITY: "資本",
  REVENUE: "收入",
  COGS: "銷貨成本",
  EXPENSE: "費用",
};

function emptyLine() {
  return { accountCode: "", debit: "", credit: "" };
}

export function EntryForm({ draftId }: { draftId?: string }) {
  const router = useRouter();
  const accountsQ = trpc.account.list.useQuery();
  const postMutation = trpc.journal.post.useMutation();
  const [posted, setPosted] = useState<{ entryNo: number; hash: string } | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const draft = useLiveQuery(
    () => (draftId ? getLocalDB().drafts.get(draftId) : undefined),
    [draftId],
  );

  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    values: draft
      ? {
          entryDate: draft.entryDate,
          description: draft.description,
          lines: draft.lines.map((l) => ({
            accountCode: l.accountCode,
            debit: l.debit,
            credit: l.credit,
          })),
        }
      : undefined,
    defaultValues: {
      entryDate: today,
      description: "",
      lines: [emptyLine(), emptyLine()],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });

  const lines = watch("lines");
  const totalDebit = lines.reduce((s, l) => s + (parseFloat(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0);
  const bothEmpty = totalDebit === 0 && totalCredit === 0;
  const balanced = Math.abs(totalDebit - totalCredit) < 0.001 && !bothEmpty;
  const diff = Math.abs(totalDebit - totalCredit);
  const linesRootError =
    (errors.lines as { root?: { message?: string }; message?: string } | undefined)?.root
      ?.message ?? errors.lines?.message;

  const accounts = accountsQ.data ?? [];
  const byType = useMemo(() => {
    const m = new Map<string, typeof accounts>();
    for (const a of accounts) {
      if (!m.has(a.type)) m.set(a.type, []);
      m.get(a.type)!.push(a);
    }
    return m;
  }, [accounts]);

  // 以 draftId 載入草稿後填入表單（useLiveQuery 於上方宣告，避免 TDZ）
  const draftForSave = draft ?? null;

  async function handleSaveDraft() {
    const values = getValues();
    if (values.lines.length === 0) return;
    const now = Date.now();
    const draftToSave: Draft = {
      id: draftForSave?.id ?? newDraftId(),
      companyId: "",
      entryDate: values.entryDate,
      description: values.description,
      lines: values.lines.map((l) => ({
        accountCode: l.accountCode,
        debit: l.debit || "0",
        credit: l.credit || "0",
      })),
      createdAt: draftForSave?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      postedEntryId: null,
    };
    await saveLocalDraft(draftToSave);
    setSaveMsg(
      `已存做未入帳草稿（只存呢部機）（${formatDateTime(new Date())}）`,
    );
    if (getDraftKey()) {
      try {
        await syncDrafts({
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
        setSaveMsg("已存做未入帳草稿，並加密備份到雲端 ✅");
      } catch {
        setSaveMsg("已存做未入帳草稿（雲端備份失敗，稍後可以喺「未入帳草稿」頁再同步）");
      }
    } else {
      setSaveMsg("已存做未入帳草稿（登入金鑰未解鎖，暫時未備份到雲端）");
    }
  }

  async function onSubmit(values: FormValues) {
    setFormError(null);
    try {
      const result = await postMutation.mutateAsync({
        entryDate: values.entryDate,
        description: values.description,
        lines: values.lines.map((l) => ({
          accountCode: l.accountCode,
          debit: l.debit || "0",
          credit: l.credit || "0",
        })),
      });
      if (draftForSave) await markDraftPosted(draftForSave.id, result.entryId);
      setPosted(result);
    } catch (e) {
      const msg = friendlyError(e);
      // 離線/伺服器錯誤：資料仍在本地草稿，不遺失
      await handleSaveDraft().catch(() => undefined);
      setFormError(`${msg}。已自動存做未入帳草稿，可以稍後再試。`);
    }
  }

  if (posted) {
    return (
      <div
        role="status"
        className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-4"
      >
        <h2 className="text-xl font-bold text-green-700">✅ 已入帳</h2>
        <p className="text-slate-600">
          帳目編號 <span className="font-mono font-bold">#{String(posted.entryNo).padStart(3, "0")}</span>{" "}
          已正式寫入帳簿，可以喺「帳目紀錄」睇到。
        </p>
        <div>
          <p className="text-xs text-slate-500 mb-1">
            呢筆帳嘅防改紀錄碼（hash 鏈）— 之後可以喺「帳目防改檢查」驗證
          </p>
          <p className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 break-all">
            {posted.hash}
          </p>
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 pt-2 sm:flex-row">
          <Button
            variant="secondary"
            icon={<Icon name="plus" size={16} />}
            onClick={() => {
              setPosted(null);
              reset({ entryDate: today, description: "", lines: [emptyLine(), emptyLine()] });
            }}
          >
            再記一筆帳
          </Button>
          <Button
            variant="primary"
            icon={<Icon name="list" size={16} />}
            onClick={() => router.push("/dashboard/entries")}
          >
            前往帳目紀錄
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {/* Step 1 */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">1 幾時、做乜</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              日期（幾時）
            </label>
            <input
              type="date"
              {...register("entryDate")}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.entryDate && (
              <p className="text-xs text-red-600 mt-1">{errors.entryDate.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              摘要（做乜）
            </label>
            <input
              {...register("description")}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="例：10 月辦公室租金／銀行收到客戶貨款"
            />
            {errors.description && (
              <p className="text-xs text-red-600 mt-1">{errors.description.message}</p>
            )}
          </div>
        </div>
      </section>

      {/* Step 2 */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">2 錢去邊、錢從邊嚟</h2>
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800">
          例：公司收到客戶 $1,000 → 借方（錢去邊）：銀行存款 $1,000；貸方（錢從邊嚟）：銷貨收入
          $1,000
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-2 w-64">會計科目（呢筆錢關乜事）</th>
                <th className="py-2 w-40">借方（錢去邊）</th>
                <th className="py-2 w-40">貸方（錢從邊嚟）</th>
                <th className="py-2 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field, i) => (
                <tr key={field.id} className="border-b border-slate-100">
                  <td className="py-2 pr-2">
                    <select
                      {...register(`lines.${i}.accountCode`)}
                      aria-label={`第 ${i + 1} 行會計科目`}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                    >
                      <option value="">選擇科目…</option>
                      {[...byType.entries()].map(([type, list]) => (
                        <optgroup key={type} label={TYPE_LABEL[type] ?? type}>
                          {list.map((a) => (
                            <option key={a.code} value={a.code}>
                              {a.name}（{TYPE_LABEL[a.type] ?? a.type}）
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {errors.lines?.[i]?.accountCode?.message && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.lines[i]?.accountCode?.message}
                      </p>
                    )}
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      {...register(`lines.${i}.debit`)}
                      inputMode="decimal"
                      placeholder="0.00"
                      aria-label={`第 ${i + 1} 行借方（錢去邊）`}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-right font-mono"
                    />
                    {errors.lines?.[i]?.debit?.message && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.lines[i]?.debit?.message}
                      </p>
                    )}
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      {...register(`lines.${i}.credit`)}
                      inputMode="decimal"
                      placeholder="0.00"
                      aria-label={`第 ${i + 1} 行貸方（錢從邊嚟）`}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-right font-mono"
                    />
                    {errors.lines?.[i]?.credit?.message && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.lines[i]?.credit?.message}
                      </p>
                    )}
                  </td>
                  <td className="py-2">
                    {fields.length > 2 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        icon={<Icon name="trash" size={14} />}
                        onClick={() => remove(i)}
                        className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        移除呢一行
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          icon={<Icon name="plus" size={14} />}
          onClick={() => append(emptyLine())}
        >
          新增一行
        </Button>
      </section>

      {/* Step 3 */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">3 核對後入帳</h2>

        <div
          data-testid="entry-form-balance"
          className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 text-sm space-y-1.5"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span>
              借方（錢去邊）：
              <span className="font-mono font-semibold">{formatMoney(totalDebit)}</span>
            </span>
            <span>
              貸方（錢從邊嚟）：
              <span className="font-mono font-semibold">{formatMoney(totalCredit)}</span>
            </span>
          </div>
          <p
            className={`text-sm font-medium ${
              bothEmpty ? "text-slate-500" : balanced ? "text-green-600" : "text-red-600"
            }`}
          >
            {bothEmpty
              ? "請填入金額（借方＝錢去邊；貸方＝錢從邊嚟）"
              : balanced
                ? "✓ 左右對數（借＝貸）"
                : totalDebit > totalCredit
                  ? `✗ 仲爭 ${formatMoney(diff)}：請補返去貸方（錢從邊嚟）`
                  : `✗ 貸方多咗 ${formatMoney(diff)}：請補返去借方（錢去邊）`}
          </p>
          {linesRootError && !linesRootError.startsWith("左右未對數") && (
            <p className="text-xs text-red-600">{linesRootError}</p>
          )}
        </div>

        {formError && <p className="text-sm text-red-600">{formError}</p>}
        {saveMsg && (
          <p role="status" className="text-sm text-slate-600">
            {saveMsg}
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 sm:mr-auto">
            <span>確認入帳後會寫入正式帳簿，唔可以再改；錯咗要作廢再入一筆。</span>
            <InfoTip text="入帳（會計叫「過帳」）：將呢筆帳正式寫入帳簿，寫入後不可修改。" />
          </p>
          <Button
            type="button"
            variant="secondary"
            icon={<Icon name="save" size={16} />}
            onClick={handleSaveDraft}
          >
            儲存未入帳草稿
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={postMutation.isPending}
            icon={<Icon name="send" size={16} />}
          >
            {postMutation.isPending ? "入帳中…" : "確認入帳（過帳）"}
          </Button>
        </div>
      </section>
    </form>
  );
}
