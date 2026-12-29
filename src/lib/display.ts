/**
 * 行外人友善顯示工具：統一金額、日期、角色、狀態同錯誤訊息。
 * 只影響 UI 文案，唔改任何後端邏輯。
 */

export const ROLE_LABEL: Record<string, string> = {
  OWNER: "老闆・管理員",
  ADMIN: "管理員",
  ACCOUNTANT: "會計",
  VIEWER: "只可睇",
};

export function roleLabel(role: string | null | undefined): string {
  if (!role) return "";
  return ROLE_LABEL[role] ?? role;
}

export const ENTRY_STATUS_LABEL: Record<string, string> = {
  POSTED: "已入帳",
  VOID: "已作廢",
  DRAFT: "未入帳",
};

export function entryStatusLabel(status: string): string {
  return ENTRY_STATUS_LABEL[status] ?? status;
}

/** 金額統一格式：$1,000.00 */
export function formatMoney(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return "$0.00";
  const abs = Math.abs(n).toLocaleString("en-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `-$${abs}` : `$${abs}`;
}

/** 日期統一格式：YYYY-MM-DD */
export function formatDate(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** 日期時間統一格式：YYYY-MM-DD HH:mm（本地時區） */
export function formatDateTime(value: Date | string | number): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return formatDate(String(value));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const AUDIT_ACTION_LABEL: Record<string, string> = {
  JOURNAL_POST: "新增帳目（已入帳）",
  JOURNAL_VOID: "作廢帳目",
  USER_CREATE: "建立用戶",
  USER_FREEZE: "凍結帳號",
  USER_UNFREEZE: "解凍帳號",
  INVITE_CREATE: "發出邀請",
  INVITE_ACCEPT: "接受邀請",
  PASSWORD_RESET: "重設密碼",
  SETUP_COMPLETE: "完成系統安裝",
  SUBSCRIPTION_UPDATED: "更新付款訂閱",
  PERIOD_LOCK: "封帳",
  PERIOD_UNLOCK: "解封帳目",
  INTEGRATION_CLIENT_CREATE: "建立整合連線",
  INTEGRATION_CLIENT_UPDATE: "更新整合連線",
  INTEGRATION_APPROVAL_APPROVE: "批准外部帳目",
  INTEGRATION_APPROVAL_REJECT: "拒絕外部帳目",
  INTEGRATION_DOCUMENT_UPLOAD: "上傳文件",
  INTEGRATION_MAPPINGS_UPDATE: "更新科目對應",
  INTEGRATION_PARTY_UPSERT: "更新客戶／供應商",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABEL[action] ?? action;
}

/** 將後端／技術錯誤翻譯成白話；認唔到就保留原本中文訊息。 */
export function friendlyError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const msg = raw.trim();
  if (!msg) return "操作失敗，請再試一次";

  if (/UNBALANCED|借貸不平衡|Σ Debit/i.test(msg)) {
    return "左右未對數：借方（錢去邊）總數要等於貸方（錢從邊嚟）總數";
  }
  if (/ACCOUNT_NOT_MAPPED|科目不存在|非本租戶/i.test(msg)) {
    return "有科目搵唔到，請重新揀一次科目";
  }
  if (/分錄至少需要/i.test(msg)) return "最少要有一行帳目";
  if (/金額格式錯誤/i.test(msg)) {
    return "金額格式唔啱，請輸入數字（例如 1000 或 1000.50）";
  }
  if (/每行借貸不得同時為 0/i.test(msg)) return "每一行都要填金額";
  if (/DUPLICATE|已經存在|重複/i.test(msg)) return "呢筆帳已經入過，唔需要重複入";
  if (/PERIOD_CLOSED|封帳|已關閉/i.test(msg)) return "呢個月份已經封帳，唔可以再改";
  if (/CHAIN_CONFLICT|衝突/i.test(msg)) return "系統同時寫入衝突，請再試一次";
  if (/TIMESTAMP_SKEW/i.test(msg)) return "系統時間對唔上，請檢查時間設定";
  if (/INVALID_SIGNATURE|INVALID_CREDENTIALS/i.test(msg)) return "連線憑證無效，請聯絡管理員";
  if (/UNAUTHORIZED|尚未登入/i.test(msg)) return "請重新登入";
  if (/FORBIDDEN|權限/i.test(msg)) return "你冇權限做呢個操作";
  if (/不能凍結自己/i.test(msg)) return "唔可以凍結自己嘅帳號";
  if (/僅公司負責人.*OWNER/i.test(msg)) return "只有老闆（OWNER）可以凍結老闆帳號";
  if (/僅公司負責人|OWNER.*可(以)?(付款|管理)/.test(msg)) {
    return "只有老闆可以管理付款";
  }
  if (/STRIPE_NOT_CONFIGURED|尚未設定 Stripe/i.test(msg)) {
    return "系統未設定付款功能，暫時未能付款";
  }
  if (/^密碼錯誤$/.test(msg)) return "密碼唔啱，請再試";
  if (/驗證碼錯誤/.test(msg)) return "驗證器驗證碼唔啱，請確認手機時間同步後再試";
  if (/尚未啟用 MFA/.test(msg)) return "你仲未開啟雙重認證";
  if (/非本公司成員/.test(msg)) return "對方唔係呢間公司嘅成員";
  if (/尚未選擇公司/.test(msg)) return "請先揀選一間公司";

  // 認唔到但睇落係中文訊息，照顯示；否則用通用提示
  if (/[\u4e00-\u9fff]/.test(msg)) return msg;
  return "操作失敗，請再試一次";
}
