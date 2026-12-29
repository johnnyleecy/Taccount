/**
 * 整合 API 業務邏輯（/api/integration/v1/*）
 * 對接 claudecode_account 的 FlowautoClient；所有寫入重用正式過帳引擎
 * （posting.ts：借貸平衡二次覆核 → SHA-256 hash 鏈 → 快照級聯 → audit_log）。
 */
import { Prisma } from "@/generated/prisma/client";
import type {
  Company,
  IntegrationApproval,
  IntegrationClient,
  IntegrationDocument,
  JournalEntry,
  Party,
} from "@/generated/prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db";
import { postEntry, voidEntry, PostingError, type EntrySource } from "@/server/services/posting";
import { IntegrationError } from "@/server/integration/errors";
import { sha256Hex } from "@/server/integration/crypto";
import { emitEvent, flushEvents } from "@/server/integration/webhooks";
import type { IntegrationContext } from "@/server/integration/auth";
import { validateWebhookUrl } from "@/server/security";

const AMOUNT_RE = /^\d{1,15}(\.\d{1,2})?$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const SOURCE_SYSTEM = "claudecode";

type MappedLine = { accountCode: string; debit: string; credit: string; description?: string };

type ApprovalPayload = {
  sourceEntryId: string;
  entryDate: string;
  description: string;
  sourceType: string | null;
  sourceNumber: string | null;
  partyId: string | null;
  lines: MappedLine[];
};

type Result = { status: number; body: unknown };

function ok(body: unknown, status = 200): Result {
  return { status, body };
}

async function audit(
  ctx: IntegrationContext,
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      companyId: ctx.company.id,
      userId: ctx.client.createdById,
      action,
      entity,
      entityId,
      details: { ...details, via: "integration", keyId: ctx.client.keyId, actor: ctx.actor },
      ip: ctx.ip,
    },
  });
}

function parseJsonBody(rawBody: Buffer): unknown {
  if (rawBody.length === 0) return {};
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new IntegrationError(400, "INVALID_JSON", "請求 body 不是有效 JSON");
  }
}

function parseWith<S extends z.ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new IntegrationError(
      422,
      "VALIDATION_ERROR",
      issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "輸入驗證失敗",
      parsed.error.issues,
    );
  }
  return parsed.data;
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function mapPostingError(e: unknown): never {
  if (e instanceof PostingError) {
    if (e.code === "UNBALANCED") throw new IntegrationError(422, "UNBALANCED", e.message);
    if (e.code === "INVALID_ACCOUNT") throw new IntegrationError(422, "ACCOUNT_NOT_MAPPED", e.message);
    if (e.code === "NOT_FOUND") throw new IntegrationError(404, "NOT_FOUND", e.message);
    throw new IntegrationError(409, "CHAIN_CONFLICT", e.message);
  }
  throw e;
}

// ---------- company ----------

function companyJson(company: Company, client: IntegrationClient): Record<string, unknown> {
  return {
    id: company.id,
    name: company.name,
    code: company.code,
    externalCompanyCode: client.externalCompanyCode ?? company.code,
    subscriptionStatus: company.subscriptionStatus,
    currentPeriodEnd: company.currentPeriodEnd ? company.currentPeriodEnd.toISOString() : null,
    active: company.subscriptionStatus === "ACTIVE",
    createdAt: company.createdAt.toISOString(),
  };
}

export function getCompany(ctx: IntegrationContext): Result {
  return ok({ company: companyJson(ctx.company, ctx.client) });
}

const putCompanySchema = z.object({
  externalCompanyCode: z.string().min(1).max(100).nullable().optional(),
  webhookUrl: z.string().url().max(500).nullable().optional(),
  requireApproval: z.boolean().optional(),
  name: z.string().min(1).max(200).optional(),
});

export async function putCompany(ctx: IntegrationContext, rawBody: Buffer): Promise<Result> {
  const input = parseWith(putCompanySchema, parseJsonBody(rawBody));
  let webhookUrl = input.webhookUrl;
  if (webhookUrl) {
    try {
      webhookUrl = await validateWebhookUrl(webhookUrl);
    } catch (e) {
      throw new IntegrationError(
        422,
        "INVALID_WEBHOOK_URL",
        e instanceof Error ? e.message : "webhook URL 不允許",
      );
    }
  }
  const updated = await prisma.integrationClient.update({
    where: { id: ctx.client.id },
    data: {
      ...(input.externalCompanyCode !== undefined
        ? { externalCompanyCode: input.externalCompanyCode }
        : {}),
      ...(input.webhookUrl !== undefined ? { webhookUrl } : {}),
      ...(input.requireApproval !== undefined ? { requireApproval: input.requireApproval } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
    },
  });
  await audit(ctx, "INTEGRATION_CLIENT_UPDATE", "IntegrationClient", ctx.client.id, {
    externalCompanyCode: updated.externalCompanyCode,
    webhookUrl: updated.webhookUrl,
    requireApproval: updated.requireApproval,
    name: updated.name,
  });
  return ok({ company: companyJson(ctx.company, updated) });
}

export async function getCompanyStatus(ctx: IntegrationContext): Promise<Result> {
  const memberships = await prisma.userCompany.findMany({
    where: { companyId: ctx.company.id },
    include: {
      user: { select: { id: true, name: true, email: true, isFrozen: true } },
    },
    orderBy: { id: "asc" },
  });
  return ok({
    company: companyJson(ctx.company, ctx.client),
    members: memberships.map((m) => ({
      id: m.user.id,
      name: m.user.name,
      email: m.user.email,
      phone: null,
      role: m.role,
      isFrozen: m.user.isFrozen,
    })),
  });
}

// ---------- accounts & mappings ----------

export async function listAccounts(ctx: IntegrationContext): Promise<Result> {
  const accounts = await prisma.accountChart.findMany({
    where: { companyId: ctx.company.id, isActive: true },
    orderBy: { code: "asc" },
    select: { code: true, name: true, type: true, normal: true },
  });
  return ok({ accounts });
}

export async function listAccountMappings(
  ctx: IntegrationContext,
  sourceSystem: string | null,
): Promise<Result> {
  const mappings = await prisma.integrationAccountMapping.findMany({
    where: { companyId: ctx.company.id, sourceSystem: sourceSystem || SOURCE_SYSTEM },
    orderBy: { sourceCode: "asc" },
    select: { sourceCode: true, targetCode: true },
  });
  return ok({ mappings });
}

const putMappingsSchema = z.object({
  sourceSystem: z.string().min(1).max(50).default(SOURCE_SYSTEM),
  mappings: z
    .array(
      z.object({
        sourceCode: z.string().min(1).max(50),
        targetCode: z.string().min(1).max(50),
      }),
    )
    .min(1)
    .max(1000),
});

export async function putAccountMappings(
  ctx: IntegrationContext,
  rawBody: Buffer,
): Promise<Result> {
  const input = parseWith(putMappingsSchema, parseJsonBody(rawBody));
  const targets = [...new Set(input.mappings.map((m) => m.targetCode))];
  const existing = await prisma.accountChart.findMany({
    where: { companyId: ctx.company.id, code: { in: targets } },
    select: { code: true },
  });
  const existingSet = new Set(existing.map((a) => a.code));
  const missing = targets.filter((t) => !existingSet.has(t));
  if (missing.length > 0) {
    throw new IntegrationError(
      422,
      "ACCOUNT_NOT_MAPPED",
      `目標科目不存在：${missing.join(", ")}`,
      { targetCodes: missing },
    );
  }
  await prisma.$transaction(
    input.mappings.map((m) =>
      prisma.integrationAccountMapping.upsert({
        where: {
          companyId_sourceSystem_sourceCode: {
            companyId: ctx.company.id,
            sourceSystem: input.sourceSystem,
            sourceCode: m.sourceCode,
          },
        },
        create: {
          companyId: ctx.company.id,
          sourceSystem: input.sourceSystem,
          sourceCode: m.sourceCode,
          targetCode: m.targetCode,
        },
        update: { targetCode: m.targetCode },
      }),
    ),
  );
  await audit(ctx, "INTEGRATION_MAPPINGS_UPDATE", "IntegrationAccountMapping", null, {
    sourceSystem: input.sourceSystem,
    count: input.mappings.length,
  });
  const mappings = await prisma.integrationAccountMapping.findMany({
    where: { companyId: ctx.company.id, sourceSystem: input.sourceSystem },
    orderBy: { sourceCode: "asc" },
    select: { sourceCode: true, targetCode: true },
  });
  return ok({ mappings });
}

// ---------- parties ----------

const partySchema = z.object({
  externalId: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  type: z.string().min(1).max(50).optional(),
  partyNo: z.string().max(100).optional(),
});

function formatParty(p: Party): Record<string, unknown> {
  return {
    id: p.id,
    externalId: p.externalId,
    name: p.name,
    type: p.type,
    partyNo: p.partyNo,
    createdAt: p.createdAt.toISOString(),
  };
}

export async function upsertParty(ctx: IntegrationContext, rawBody: Buffer): Promise<Result> {
  const input = parseWith(partySchema, parseJsonBody(rawBody));
  const party = await prisma.party.upsert({
    where: {
      companyId_externalId: { companyId: ctx.company.id, externalId: input.externalId },
    },
    create: {
      companyId: ctx.company.id,
      externalId: input.externalId,
      name: input.name,
      type: input.type ?? "customer",
      partyNo: input.partyNo ?? null,
    },
    update: {
      name: input.name,
      ...(input.type ? { type: input.type } : {}),
      ...(input.partyNo !== undefined ? { partyNo: input.partyNo } : {}),
    },
  });
  await audit(ctx, "INTEGRATION_PARTY_UPSERT", "Party", party.id, {
    externalId: party.externalId,
    name: party.name,
  });
  return ok({ party: formatParty(party) }, 201);
}

// ---------- journal ----------

const journalLineSchema = z.object({
  sourceAccountCode: z.string().min(1).max(50),
  debit: z.string().regex(AMOUNT_RE, "金額格式錯誤"),
  credit: z.string().regex(AMOUNT_RE, "金額格式錯誤"),
  description: z.string().max(200).optional().nullable(),
});

const journalSchema = z.object({
  sourceEntryId: z.string().min(1).max(200),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式應為 YYYY-MM-DD"),
  description: z.string().min(1).max(200),
  sourceType: z.string().max(50).optional().nullable(),
  sourceNumber: z.string().max(100).optional().nullable(),
  partyExternalId: z.string().max(200).optional().nullable(),
  partyName: z.string().max(200).optional().nullable(),
  partyType: z.string().max(50).optional().nullable(),
  lines: z.array(journalLineSchema).min(2, "複式記帳至少需要兩行明細").max(100),
});

type JournalInput = z.infer<typeof journalSchema>;

function validateBalanced(input: JournalInput): void {
  let debit = new Prisma.Decimal(0);
  let credit = new Prisma.Decimal(0);
  for (const l of input.lines) {
    const d = new Prisma.Decimal(l.debit || "0");
    const c = new Prisma.Decimal(l.credit || "0");
    if ((d.isZero() && c.isZero()) || (d.greaterThan(0) && c.greaterThan(0))) {
      throw new IntegrationError(
        422,
        "UNBALANCED",
        `明細 ${l.sourceAccountCode} 借貸必須擇一且不可同時為 0`,
      );
    }
    debit = debit.plus(d);
    credit = credit.plus(c);
  }
  if (!debit.equals(credit)) {
    throw new IntegrationError(
      422,
      "UNBALANCED",
      `借貸不平衡：借 ${debit.toFixed(2)} ≠ 貸 ${credit.toFixed(2)}`,
    );
  }
}

async function mapLines(companyId: string, lines: JournalInput["lines"]): Promise<MappedLine[]> {
  const sourceCodes = [...new Set(lines.map((l) => l.sourceAccountCode))];
  const mappings = await prisma.integrationAccountMapping.findMany({
    where: {
      companyId,
      sourceSystem: SOURCE_SYSTEM,
      sourceCode: { in: sourceCodes },
    },
    select: { sourceCode: true, targetCode: true },
  });
  const map = new Map(mappings.map((m) => [m.sourceCode, m.targetCode]));
  const missing = sourceCodes.filter((c) => !map.has(c));
  if (missing.length > 0) {
    throw new IntegrationError(
      422,
      "ACCOUNT_NOT_MAPPED",
      `科目未設定對應：${missing.join(", ")}`,
      { sourceCodes: missing },
    );
  }
  const targets = [...new Set(mappings.map((m) => m.targetCode))];
  const accounts = await prisma.accountChart.findMany({
    where: { companyId, code: { in: targets }, isActive: true },
    select: { code: true },
  });
  const activeSet = new Set(accounts.map((a) => a.code));
  const inactive = targets.filter((t) => !activeSet.has(t));
  if (inactive.length > 0) {
    throw new IntegrationError(
      422,
      "ACCOUNT_NOT_MAPPED",
      `對應的目標科目不存在或已停用：${inactive.join(", ")}`,
      { targetCodes: inactive },
    );
  }
  return lines.map((l) => ({
    accountCode: map.get(l.sourceAccountCode)!,
    debit: new Prisma.Decimal(l.debit).toFixed(2),
    credit: new Prisma.Decimal(l.credit).toFixed(2),
    ...(l.description ? { description: l.description } : {}),
  }));
}

async function assertPeriodOpen(companyId: string, period: string): Promise<void> {
  const lock = await prisma.periodLock.findUnique({
    where: { companyId_period: { companyId, period } },
  });
  if (lock) {
    throw new IntegrationError(409, "PERIOD_CLOSED", `期間 ${period} 已結帳鎖定`);
  }
}

async function resolvePartyId(
  ctx: IntegrationContext,
  input: { partyExternalId?: string | null; partyName?: string | null; partyType?: string | null },
): Promise<string | null> {
  const externalId = input.partyExternalId?.trim();
  if (!externalId) return null;
  const name = input.partyName?.trim();
  if (name) {
    const party = await prisma.party.upsert({
      where: { companyId_externalId: { companyId: ctx.company.id, externalId } },
      create: {
        companyId: ctx.company.id,
        externalId,
        name,
        type: input.partyType?.trim() || "customer",
      },
      update: {
        name,
        ...(input.partyType?.trim() ? { type: input.partyType.trim() } : {}),
      },
    });
    return party.id;
  }
  const existing = await prisma.party.findUnique({
    where: { companyId_externalId: { companyId: ctx.company.id, externalId } },
    select: { id: true },
  });
  return existing?.id ?? null;
}

function formatEntryResult(
  entry: Pick<JournalEntry, "id" | "entryNo" | "hash" | "prevHash" | "sourceEntryId" | "status">,
  duplicate: boolean,
): Record<string, unknown> {
  return {
    status: entry.status,
    duplicate,
    entryId: entry.id,
    entryNo: entry.entryNo,
    hash: entry.hash,
    prevHash: entry.prevHash,
    sourceEntryId: entry.sourceEntryId,
  };
}

function pendingResult(approvalId: string, sourceEntryId: string, duplicate: boolean): Result {
  return ok(
    {
      entry: {
        status: "PENDING_APPROVAL",
        duplicate,
        pendingId: approvalId,
        sourceEntryId,
      },
      duplicate,
    },
    duplicate ? 200 : 201,
  );
}

async function postMapped(
  ctx: IntegrationContext,
  payload: ApprovalPayload,
  userId: string,
): Promise<Awaited<ReturnType<typeof postEntry>>> {
  const source: EntrySource = {
    sourceSystem: SOURCE_SYSTEM,
    sourceEntryId: payload.sourceEntryId,
    sourceType: payload.sourceType,
    sourceNumber: payload.sourceNumber,
    partyId: payload.partyId,
  };
  try {
    return await postEntry({
      companyId: ctx.company.id,
      userId,
      entryDate: payload.entryDate,
      description: payload.description,
      lines: payload.lines,
      ip: ctx.ip,
      source,
    });
  } catch (e) {
    mapPostingError(e);
  }
}

export async function importJournal(ctx: IntegrationContext, rawBody: Buffer): Promise<Result> {
  const input = parseWith(journalSchema, parseJsonBody(rawBody));
  validateBalanced(input);

  // 冪等：同一 sourceEntryId 已入帳 → 回傳既有分錄
  const existing = await prisma.journalEntry.findFirst({
    where: { companyId: ctx.company.id, sourceEntryId: input.sourceEntryId },
  });
  if (existing) {
    return ok({ entry: formatEntryResult(existing, true), duplicate: true });
  }

  // 已存在待批核 → 重送視為 duplicate
  const latestApproval = await prisma.integrationApproval.findFirst({
    where: { companyId: ctx.company.id, sourceEntryId: input.sourceEntryId },
    orderBy: { createdAt: "desc" },
  });
  if (latestApproval?.status === "PENDING") {
    return pendingResult(latestApproval.id, input.sourceEntryId, true);
  }

  const period = input.entryDate.slice(0, 7);
  await assertPeriodOpen(ctx.company.id, period);

  const lines = await mapLines(ctx.company.id, input.lines);
  const partyId = await resolvePartyId(ctx, input);

  const payload: ApprovalPayload = {
    sourceEntryId: input.sourceEntryId,
    entryDate: input.entryDate,
    description: input.description,
    sourceType: input.sourceType ?? null,
    sourceNumber: input.sourceNumber ?? null,
    partyId,
    lines,
  };

  if (ctx.client.requireApproval) {
    const approval = await prisma.integrationApproval.create({
      data: {
        companyId: ctx.company.id,
        clientId: ctx.client.id,
        sourceEntryId: input.sourceEntryId,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });
    await emitEvent(ctx, "journal.pending_approval", {
      entity: "IntegrationApproval",
      entityId: approval.id,
      data: {
        pendingId: approval.id,
        sourceEntryId: payload.sourceEntryId,
        sourceNumber: payload.sourceNumber,
        entryDate: payload.entryDate,
        description: payload.description,
      },
    });
    return pendingResult(approval.id, input.sourceEntryId, false);
  }

  try {
    const result = await postMapped(ctx, payload, ctx.client.createdById);
    await emitEvent(ctx, "journal.posted", {
      entity: "JournalEntry",
      entityId: result.entryId,
      data: {
        sourceEntryId: payload.sourceEntryId,
        sourceNumber: payload.sourceNumber,
        entryId: result.entryId,
        entryNo: result.entryNo,
        hash: result.hash,
      },
    });
    return ok(
      {
        entry: {
          status: "POSTED",
          duplicate: false,
          entryId: result.entryId,
          entryNo: result.entryNo,
          hash: result.hash,
          prevHash: result.prevHash,
          sourceEntryId: payload.sourceEntryId,
        },
        duplicate: false,
      },
      201,
    );
  } catch (e) {
    // 並發重送：unique(companyId, sourceEntryId) 衝突 → 回傳已存在分錄
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const raced = await prisma.journalEntry.findFirst({
        where: { companyId: ctx.company.id, sourceEntryId: input.sourceEntryId },
      });
      if (raced) return ok({ entry: formatEntryResult(raced, true), duplicate: true });
    }
    throw e;
  }
}

export async function listJournalEntries(
  ctx: IntegrationContext,
  sourceNumber: string | null,
): Promise<Result> {
  const entries = await prisma.journalEntry.findMany({
    where: {
      companyId: ctx.company.id,
      ...(sourceNumber ? { sourceNumber } : {}),
    },
    orderBy: { entryNo: "asc" },
    take: 10000,
    include: { lines: true },
  });
  return ok({
    entries: entries.map((e) => ({
      id: e.id,
      entryNo: e.entryNo,
      hash: e.hash,
      prevHash: e.prevHash,
      sourceEntryId: e.sourceEntryId,
      sourceType: e.sourceType,
      sourceNumber: e.sourceNumber,
      status: e.status,
      entryDate: formatDate(e.entryDate),
      description: e.description,
      lines: e.lines.map((l) => ({
        accountCode: l.accountCode,
        debit: l.debit.toFixed(2),
        credit: l.credit.toFixed(2),
        description: l.description,
      })),
    })),
  });
}

const voidSchema = z.object({ sourceEntryId: z.string().min(1).max(200) });

export async function voidJournal(ctx: IntegrationContext, rawBody: Buffer): Promise<Result> {
  const { sourceEntryId } = parseWith(voidSchema, parseJsonBody(rawBody));
  const entry = await prisma.journalEntry.findFirst({
    where: { companyId: ctx.company.id, sourceEntryId },
    select: { id: true, entryNo: true, status: true, entryDate: true },
  });
  if (!entry) {
    // 仲喺待批核：直接拒絕
    const pending = await prisma.integrationApproval.findFirst({
      where: { companyId: ctx.company.id, sourceEntryId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });
    if (pending) {
      const payload = pending.payload as unknown as ApprovalPayload;
      await prisma.integrationApproval.update({
        where: { id: pending.id },
        data: {
          status: "REJECTED",
          reviewNote: "作廢（批核前取消）",
          reviewedById: ctx.client.createdById,
          reviewedAt: new Date(),
        },
      });
      await emitEvent(ctx, "journal.rejected", {
        entity: "IntegrationApproval",
        entityId: pending.id,
        data: { sourceEntryId, sourceNumber: payload.sourceNumber ?? null, note: "作廢（批核前取消）" },
      });
      return ok({ ok: true, alreadyVoid: true, entryId: null, entryNo: null });
    }
    throw new IntegrationError(404, "NOT_FOUND", `找不到分錄：${sourceEntryId}`);
  }
  if (entry.status === "VOID") {
    return ok({ ok: true, alreadyVoid: true, entryId: entry.id, entryNo: entry.entryNo });
  }
  await assertPeriodOpen(ctx.company.id, formatDate(entry.entryDate).slice(0, 7));
  await voidEntry({
    companyId: ctx.company.id,
    userId: ctx.client.createdById,
    entryId: entry.id,
    ip: ctx.ip,
  });
  await emitEvent(ctx, "journal.voided", {
    entity: "JournalEntry",
    entityId: entry.id,
    data: { sourceEntryId, entryId: entry.id, entryNo: entry.entryNo },
  });
  return ok({ ok: true, alreadyVoid: false, entryId: entry.id, entryNo: entry.entryNo });
}

// ---------- approvals ----------

function formatApproval(a: IntegrationApproval): Record<string, unknown> {
  const p = (a.payload ?? {}) as Partial<ApprovalPayload>;
  return {
    id: a.id,
    sourceEntryId: a.sourceEntryId,
    status: a.status,
    postedEntryId: a.postedEntryId,
    reviewNote: a.reviewNote,
    sourceNumber: p.sourceNumber ?? null,
    entryDate: p.entryDate ?? null,
    description: p.description ?? null,
    lines: p.lines ?? [],
    createdAt: a.createdAt.toISOString(),
    reviewedAt: a.reviewedAt ? a.reviewedAt.toISOString() : null,
  };
}

export async function listApprovals(
  ctx: IntegrationContext,
  statusParam: string | null,
): Promise<Result> {
  const status = statusParam?.trim().toUpperCase();
  const valid = status === "PENDING" || status === "APPROVED" || status === "REJECTED";
  const approvals = await prisma.integrationApproval.findMany({
    where: { companyId: ctx.company.id, ...(valid ? { status } : {}) },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return ok({ approvals: approvals.map(formatApproval) });
}

const reviewSchema = z.object({ note: z.string().max(500).optional() }).passthrough();

export async function approveApproval(
  ctx: IntegrationContext,
  approvalId: string,
  rawBody: Buffer,
): Promise<Result> {
  const { note } = parseWith(reviewSchema, parseJsonBody(rawBody));
  const approval = await prisma.integrationApproval.findFirst({
    where: { id: approvalId, companyId: ctx.company.id },
  });
  if (!approval) throw new IntegrationError(404, "NOT_FOUND", "找不到批核項目");
  if (approval.status === "APPROVED") {
    return ok({ approval: formatApproval(approval), duplicate: true });
  }
  if (approval.status === "REJECTED") {
    throw new IntegrationError(409, "ALREADY_REVIEWED", "此分錄已被拒絕");
  }
  const payload = approval.payload as unknown as ApprovalPayload;
  const period = payload.entryDate.slice(0, 7);
  await assertPeriodOpen(ctx.company.id, period);

  const reviewerId = ctx.client.createdById;
  const now = new Date();
  // 樂觀鎖搶佔：只有 PENDING 先可以轉 APPROVED，防並發重複入帳
  const claimed = await prisma.integrationApproval.updateMany({
    where: { id: approval.id, status: "PENDING" },
    data: { status: "APPROVED", reviewedById: reviewerId, reviewedAt: now, reviewNote: note ?? null },
  });
  if (claimed.count === 0) {
    const fresh = await prisma.integrationApproval.findUniqueOrThrow({ where: { id: approval.id } });
    if (fresh.status === "APPROVED") return ok({ approval: formatApproval(fresh), duplicate: true });
    throw new IntegrationError(409, "ALREADY_REVIEWED", "此分錄已被處理");
  }

  let posted: Awaited<ReturnType<typeof postEntry>>;
  try {
    posted = await postMapped(ctx, payload, reviewerId);
  } catch (e) {
    // 入帳失敗（例如科目被停用）→ 還原為 PENDING，唔好卡死
    await prisma.integrationApproval
      .updateMany({
        where: { id: approval.id, status: "APPROVED", postedEntryId: null },
        data: { status: "PENDING", reviewedById: null, reviewedAt: null, reviewNote: null },
      })
      .catch(() => {});
    throw e;
  }

  const updated = await prisma.integrationApproval.update({
    where: { id: approval.id },
    data: { postedEntryId: posted.entryId },
  });
  await audit(ctx, "INTEGRATION_APPROVAL_APPROVE", "IntegrationApproval", approval.id, {
    sourceEntryId: payload.sourceEntryId,
    entryId: posted.entryId,
    entryNo: posted.entryNo,
    note: note ?? null,
  });
  await emitEvent(ctx, "journal.approved", {
    entity: "IntegrationApproval",
    entityId: approval.id,
    data: {
      sourceEntryId: payload.sourceEntryId,
      sourceNumber: payload.sourceNumber,
      entryId: posted.entryId,
      entryNo: posted.entryNo,
      hash: posted.hash,
      note: note ?? null,
    },
  });
  return ok({
    approval: formatApproval(updated),
    entry: {
      status: "POSTED",
      entryId: posted.entryId,
      entryNo: posted.entryNo,
      hash: posted.hash,
      prevHash: posted.prevHash,
      sourceEntryId: payload.sourceEntryId,
    },
  });
}

export async function rejectApproval(
  ctx: IntegrationContext,
  approvalId: string,
  rawBody: Buffer,
): Promise<Result> {
  const { note } = parseWith(reviewSchema, parseJsonBody(rawBody));
  const approval = await prisma.integrationApproval.findFirst({
    where: { id: approvalId, companyId: ctx.company.id },
  });
  if (!approval) throw new IntegrationError(404, "NOT_FOUND", "找不到批核項目");
  if (approval.status === "REJECTED") {
    return ok({ approval: formatApproval(approval), duplicate: true });
  }
  if (approval.status === "APPROVED") {
    throw new IntegrationError(409, "ALREADY_APPROVED", "此分錄已批核入帳");
  }
  const payload = approval.payload as unknown as ApprovalPayload;
  const reviewerId = ctx.client.createdById;
  const claimed = await prisma.integrationApproval.updateMany({
    where: { id: approval.id, status: "PENDING" },
    data: {
      status: "REJECTED",
      reviewedById: reviewerId,
      reviewedAt: new Date(),
      reviewNote: note ?? "rejected by reviewer",
    },
  });
  if (claimed.count === 0) {
    const fresh = await prisma.integrationApproval.findUniqueOrThrow({ where: { id: approval.id } });
    if (fresh.status === "REJECTED") return ok({ approval: formatApproval(fresh), duplicate: true });
    throw new IntegrationError(409, "ALREADY_APPROVED", "此分錄已批核入帳");
  }
  const updated = await prisma.integrationApproval.findUniqueOrThrow({ where: { id: approval.id } });
  await audit(ctx, "INTEGRATION_APPROVAL_REJECT", "IntegrationApproval", approval.id, {
    sourceEntryId: payload.sourceEntryId,
    note: updated.reviewNote,
  });
  await emitEvent(ctx, "journal.rejected", {
    entity: "IntegrationApproval",
    entityId: approval.id,
    data: {
      sourceEntryId: payload.sourceEntryId,
      sourceNumber: payload.sourceNumber,
      note: updated.reviewNote,
    },
  });
  return ok({ approval: formatApproval(updated) });
}

// ---------- periods ----------

export async function listPeriods(ctx: IntegrationContext): Promise<Result> {
  const locks = await prisma.periodLock.findMany({
    where: { companyId: ctx.company.id },
    orderBy: { period: "asc" },
  });
  return ok({
    periodLocks: locks.map((l) => ({
      period: l.period,
      note: l.note,
      lockedAt: l.createdAt.toISOString(),
    })),
  });
}

const periodSchema = z.object({
  period: z.string().regex(PERIOD_RE, "期間格式應為 YYYY-MM"),
  note: z.string().max(500).optional(),
});

export async function lockPeriod(ctx: IntegrationContext, rawBody: Buffer): Promise<Result> {
  const { period, note } = parseWith(periodSchema, parseJsonBody(rawBody));
  const lock = await prisma.periodLock.upsert({
    where: { companyId_period: { companyId: ctx.company.id, period } },
    create: {
      companyId: ctx.company.id,
      period,
      note: note ?? null,
      lockedById: ctx.client.createdById,
    },
    update: { note: note ?? null, lockedById: ctx.client.createdById },
  });
  await audit(ctx, "PERIOD_LOCK", "PeriodLock", lock.id, { period, note: lock.note });
  await emitEvent(ctx, "period.locked", {
    entity: "PeriodLock",
    entityId: lock.id,
    data: { period, note: lock.note },
  });
  return ok({
    periodLock: { period: lock.period, note: lock.note, lockedAt: lock.createdAt.toISOString() },
  });
}

export async function unlockPeriod(ctx: IntegrationContext, rawBody: Buffer): Promise<Result> {
  const { period } = parseWith(
    z.object({ period: z.string().regex(PERIOD_RE, "期間格式應為 YYYY-MM") }),
    parseJsonBody(rawBody),
  );
  const deleted = await prisma.periodLock.deleteMany({
    where: { companyId: ctx.company.id, period },
  });
  if (deleted.count > 0) {
    await audit(ctx, "PERIOD_UNLOCK", "PeriodLock", null, { period });
    await emitEvent(ctx, "period.unlocked", {
      entity: "PeriodLock",
      data: { period },
    });
  }
  return ok({ ok: true, removed: deleted.count > 0 });
}

// ---------- documents ----------

function formatDocument(d: IntegrationDocument): Record<string, unknown> {
  return {
    id: d.id,
    documentType: d.documentType,
    documentNo: d.documentNo,
    fileName: d.fileName,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    sha256: d.sha256,
    sourceId: d.sourceId,
    partyExternalId: d.partyExternalId,
    entrySourceId: d.entrySourceId,
    entryId: d.entryId,
    createdAt: d.createdAt.toISOString(),
  };
}

function optStr(v: FormDataEntryValue | null, maxLen = 200): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s) return null;
  if (s.length > maxLen) {
    throw new IntegrationError(422, "VALIDATION_ERROR", `欄位長度超過上限（${maxLen}）`);
  }
  return s;
}

export async function uploadDocument(
  ctx: IntegrationContext,
  rawBody: Buffer,
  contentType: string | null,
): Promise<Result> {
  if (!contentType || !contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new IntegrationError(400, "INVALID_MULTIPART", "Content-Type 必須是 multipart/form-data");
  }
  let form: FormData;
  try {
    form = await new Request("http://internal.local/upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Uint8Array(rawBody),
    }).formData();
  } catch {
    throw new IntegrationError(400, "INVALID_MULTIPART", "無法解析 multipart 表單");
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    throw new IntegrationError(422, "VALIDATION_ERROR", "缺少 file 欄位");
  }
  const content = Buffer.from(await file.arrayBuffer());
  if (content.length === 0) {
    throw new IntegrationError(422, "VALIDATION_ERROR", "file 內容為空");
  }
  const documentType = optStr(form.get("documentType"), 100) ?? "other";
  const documentNo = optStr(form.get("documentNo"), 200);
  const sourceId = optStr(form.get("sourceId"), 200);
  const partyExternalId = optStr(form.get("partyExternalId"), 200);
  const entrySourceId = optStr(form.get("entrySourceId"), 200);
  const sha256 = sha256Hex(content);

  const existing = await prisma.integrationDocument.findFirst({
    where: {
      companyId: ctx.company.id,
      sha256,
      documentType,
      documentNo,
      sourceId,
    },
  });
  if (existing) {
    return ok({ document: formatDocument(existing), duplicate: true });
  }

  const entry = entrySourceId
    ? await prisma.journalEntry.findFirst({
        where: { companyId: ctx.company.id, sourceEntryId: entrySourceId },
        select: { id: true },
      })
    : null;
  const party = partyExternalId
    ? await prisma.party.findUnique({
        where: { companyId_externalId: { companyId: ctx.company.id, externalId: partyExternalId } },
        select: { id: true },
      })
    : null;

  const doc = await prisma.integrationDocument.create({
    data: {
      companyId: ctx.company.id,
      clientId: ctx.client.id,
      documentType,
      documentNo,
      fileName: (file.name || `upload-${sha256.slice(0, 8)}`).slice(0, 255),
      mimeType: file.type ? file.type.slice(0, 100) : null,
      sizeBytes: content.length,
      sha256,
      content,
      sourceId,
      partyExternalId,
      entrySourceId,
      entryId: entry?.id ?? null,
      partyId: party?.id ?? null,
    },
  });
  await audit(ctx, "INTEGRATION_DOCUMENT_UPLOAD", "IntegrationDocument", doc.id, {
    documentType,
    documentNo,
    fileName: doc.fileName,
    sha256,
    sizeBytes: doc.sizeBytes,
  });
  return ok({ document: formatDocument(doc), duplicate: false }, 201);
}

export async function listDocuments(
  ctx: IntegrationContext,
  params: URLSearchParams,
): Promise<Result> {
  const pick = (k: string): string | undefined => {
    const v = params.get(k)?.trim();
    return v ? v : undefined;
  };
  const documentType = pick("documentType");
  const documentNo = pick("documentNo");
  const sourceId = pick("sourceId");
  const entrySourceId = pick("entrySourceId");
  const docs = await prisma.integrationDocument.findMany({
    where: {
      companyId: ctx.company.id,
      ...(documentType ? { documentType } : {}),
      ...(documentNo ? { documentNo } : {}),
      ...(sourceId ? { sourceId } : {}),
      ...(entrySourceId ? { entrySourceId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true,
      documentType: true,
      documentNo: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      sha256: true,
      sourceId: true,
      partyExternalId: true,
      entrySourceId: true,
      entryId: true,
      createdAt: true,
    },
  });
  return ok({ documents: docs.map((d) => formatDocument(d as IntegrationDocument)) });
}

// ---------- events ----------

export async function flushIntegrationEvents(ctx: IntegrationContext): Promise<Result> {
  return ok(await flushEvents(ctx));
}
