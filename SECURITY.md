# 安全防護（OWASP Top 10 / Cyber Security）

本文件記錄 TAccount_J 已實施嘅安全控制、對應 OWASP Top 10（2021）、已知剩餘風險同測試方法。
最後更新：2026-12-29

## 已實施控制

### A01 Broken Access Control
- **每次 API 請求以 DB 重新驗證租戶／角色**（`src/server/trpc/procedures.ts`）：
  - `authed` 會確認 JWT 內 `activeCompanyId` 仍然係 `user_companies` 成員，被移除即時失效。
  - `admin` / `adminOnly` 用 DB 角色（唔信 30 日 JWT 舊 role），降權即時生效。
  - `assertActiveAccount` 同時檢查凍結狀態及公司訂閱。
- **Server Component 頁面**（`src/server/authz.ts`）同樣以 DB 成員角色決定 `isAdmin` 及管理頁存取。
- **Dashboard layout** 傳遞 DB 成員角色／公司 ID 給 Shell，唔再用 stale JWT role。
- **邀請權限提升防護**：ADMIN 唔可以邀請 OWNER（API `invite.create` 拒收 `OWNER`；UI 移除 OWNER 選項）。
- **邀請接受**：必須係受邀電郵本人（已登入其他帳號會被 403 拒絕）；`acceptedAt` 以 `updateMany where acceptedAt: null` 原子搶佔，防並發重放；邀請 token 驗證 payload `id` + `email` 同 DB 一致。
- **密碼重設 token** 驗證 payload `uid` 同 DB `userId` 一致；使用一個 token 後會令同用戶其他未用 token 失效。
- **Stripe checkout/portal** 檢查 OWNER 角色 + 凍結狀態；錯誤唔再回傳內部 exception message。
- **Open redirect 防護**：登入 `callbackUrl` 只接受站內相對路徑（拒 `//evil.com`、`\`、外部 URL）。
- **First-run setup**：production 必須設定 `SETUP_TOKEN`（否則 503），token 用 timing-safe 比較；已有用戶後永久關閉。

### A02 Cryptographic Failures
- Session cookie 明確設定 `HttpOnly`、`SameSite=Lax`、`Path=/`，HTTPS（`AUTH_URL` https）時自動加 `Secure` + `__Secure-` 前綴（`src/auth.config.ts`）。
- 密碼 bcrypt cost 12；登入／重設／邀請／setup 限制密碼 8 位以上、**最多 72 bytes**（避免 bcrypt 截斷碰撞）。
- MFA secret AES-256-GCM 加密；`MFA_ENC_KEY` 必須剛好 32 bytes（base64）否則拒絕啟動加密操作。
- 草稿維持客戶端 PBKDF2 600,000 次 + AES-256-GCM 加密，伺服器只存密文。
- 整合 API secret 只存 SHA-256 hash + AES-GCM 密文；請求簽章 timing-safe 比對。
- 密碼重設連結：production 如果未設定 SMTP，**唔會**回傳 `devLink`（避免帳號接管）；`appUrl()` 優先使用 `APP_URL`/`AUTH_URL`，避免 Host header poisoning。

### A03 Injection
- Prisma 參數化查詢；全專案只有 tagged template `$queryRaw`（`SELECT ... FOR UPDATE`、`SELECT 1`、snapshots SQL），冇字串拼接 SQL。
- 冇 `dangerouslySetInnerHTML` / `innerHTML` / `eval` / 子進程執行。
- tRPC request body 上限 1 MB（`src/app/api/trpc/[trpc]/route.ts`）；小型 JSON API 另有 Content-Length 上限（8–32 KB）。
- 草稿 push schema 限制 iv/ciphertext/iterations/timestamp 範圍。
- 整合文件上載欄位長度上限、文件名 255 字上限。

### A04 Insecure Design
- 登入限流：同電郵 15 分鐘 5 次失敗 + 同 IP 15 分鐘 30 次失敗；**成功完成密碼 + MFA 後才 reset**（之前 ET 失敗可無限試 TOTP 嘅問題已修正）。
- 忘記密碼：IP 5 次/15 分鐘 + 每電郵 10 次/15 分鐘；回應唔洩漏帳號是否存在。
- 邀請接受：IP 30 次/15 分鐘；重置密碼：IP 10 次/15 分鐘。
- MFA 設定：`beginEnable` 密碼驗證有 rate limit；`confirmEnable` 必須帶 `beginEnable` 簽發嘅 10 分鐘 HMAC token（防止繞過密碼直接提交自選 secret）。
- 記憶體 rate-limit fallback Map 上限 10,000 key + 過期清理，防 key flooding 記憶體 DoS。
- Webhook SSRF 防護（`src/server/security.ts`）：只准 `http/https`、禁止帳密 URL、阻擋 localhost／私有網段／link-local／cloud metadata／IPv4-mapped IPv6；DNS 解析後再檢查所有 IP；`fetch` 用 `redirect: "manual"` 唔跟 302；production 預設阻擋內網（如需本機 claudecode bridge，明確設 `ALLOW_PRIVATE_WEBHOOKS=true`）。

### A05 Security Misconfiguration
- `next.config.ts` 加上：
  - `Content-Security-Policy`（`default-src 'self'`、`frame-ancestors 'none'`、`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`；production 冇 `unsafe-eval`）
  - `X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy`（停用 camera/mic/geolocation/payment/usb）
  - `Cross-Origin-Opener-Policy: same-origin`
  - production 加 `Strict-Transport-Security`
  - `poweredByHeader: false`（移除 `X-Powered-By`）
- 小型 JSON API／CSRF：state-changing endpoints（company switch、invite accept、forgot/reset、setup、Stripe checkout/portal）檢查 `Origin` / `Sec-Fetch-Site` 同源，跨站 403。
- 錯誤訊息：Stripe API 500 唔回傳內部 error message；整合 API 統一 error envelope。
- `.env.production.example` 更新 SMTP／webhook 安全說明；`.env*` 已在 `.gitignore`。

### A06 / A08 Vulnerable & Outdated Components / Integrity
- `next` 由 16.4.2 升級到 **16.5.3**（修補多個 Next.js 保安 advisory）。
- `zod` 由 3.25.76 升級到 **4.6.7**（修補 GHSA-mrhx-c7xc-m3w5 high memory exhaustion）。
- `npm audit --omit=dev` 剩餘風險見下節。
- 會計分錄保持 SHA-256 hash chain + audit log（原有設計）。

### A07 Identification & Authentication
- 登入防帳號枚舉：錯誤電郵／密碼回覆一致；不存在的帳號照做 bcrypt 比較。
- 凍結／MFA 狀態只在密碼正確後揭露。
- MFA 關閉需要密碼 + 現行 TOTP。
- 邀請 token / 密碼重設 token HMAC-SHA256 簽章 + DB 只存 SHA-256 + 期限 + 一次性。

### A09 Logging & Monitoring
- 關鍵操作寫 `audit_logs`（登入以外：posting/void、邀請、凍結、密碼重設、整合操作、訂閱更新）。
- Audit log UI 用中文 action 名；IP 正規化。
- Server 端錯誤用 `console.error`，唔回傳 stack／內部訊息給用戶。

### A10 SSRF
- 見 A04 Webhook SSRF 防護。

## 剩餘風險 / 注意事項
- **nodemailer**：`npm audit` 報 `nodemailer <= 10.1.3` 多個 high advisory，但 `next-auth@5.0.0-beta.32` peer range 限制 `^7.0.7 || ^8.0.5`，暫時冇官方 compatible 修補。本專案只寄固定模板密碼重設電郵（冇 attachment/raw/file/URL access，收件人來自 DB 或經 regex 驗證），風險已大幅降低；建議日後 next-auth 支援 nodemailer 11+ 時升級。
- **prisma CLI transitive**（`deepmerge-ts`、`effect`）：屬 build／migration CLI 依賴，唔喺 runtime request 路徑；官方建議升級 prisma 8（breaking），暫緩。
- **CSP**：Next.js App Router 需要 inline script，所以保留 `'unsafe-inline'`；如果想更嚴格，需要 nonce-based CSP（改動較大）。
- **JWT session**：密碼重設後舊 JWT 仍有效至自然到期（30 日）；如要即時撤銷所有 session，需要加 `sessionVersion`/`passwordChangedAt` 欄位同 middleware 檢查（本次未做，避免 migration 破壞現有資料）。
- **trustHost**：`authConfig.trustHost: true` 為 LAN／reverse proxy 相容保留；`APP_URL`/`AUTH_URL` 已在 production 強制用於密碼重設及 Stripe redirect。部署時請確保 `AUTH_URL` / `APP_URL` 正確設定為 https 網域。
- **`ALLOW_PRIVATE_WEBHOOKS`**：預設 production 阻擋 localhost／內網 webhook；若 claudecode bridge 真係同機／內網，部署時要明確設 `true`。

## 測試
```bash
npm run test:e2e
```
- `e2e/security.spec.ts`：headers、CSRF Origin、open redirect、ADMIN 邀請 OWNER 被拒、MFA confirmEnable 偽造 token 被拒。
- `e2e/roles-mobile.spec.ts`：角色權限、邀請同事流程（包括新用戶接受邀請、一次性連結、錯帳號被拒）。
- `e2e/auth.spec.ts`：登入、忘記／重設密碼。
- 其餘 `owner-flow.spec.ts` 覆蓋主要帳務流程。
- 額外手動驗證：SSRF URL validator 阻擋 ftp/metadata/private/localhost(prod)/credentials/IPv6 loopback，開發模式容許 localhost webhook 但 metadata 永遠阻擋。
