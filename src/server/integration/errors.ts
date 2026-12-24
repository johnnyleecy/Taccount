/**
 * 整合 API 錯誤：統一輸出 { error: { code, message, details? } }
 * claudecode_account 的 FlowautoApiError 會讀 error.code / error.message。
 */
export class IntegrationError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "IntegrationError";
  }
}
