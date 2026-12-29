# TAccount_J Playwright E2E / 易用性測試

## 執行

```bash
# 確保 dev server 行緊 http://localhost:3001（測試用系統 Chrome，唔使另外裝瀏覽器）
npm run test:e2e
```

- `playwright.config.ts`：`channel: "chrome"`、單 worker、序列執行。
- `global-setup.ts` / `global-teardown.ts`：透過 `e2e/db-cli.ts` 建立及清除獨立測試公司 **PW**
  和 4 個測試帳號（老闆／管理員／會計／只可睇），**唔會改動 LAC / DEMO / ADMIN 現有資料**。
- 測試輸出 `test-results/` 已加入 `.gitignore`。
- `e2e/db.ts` 的 `clearTestRateLimits()` 只會喺測試 setup/teardown 清除 Redis `rl:*` 速率限制 key，
  避免連續跑測試被上一輪 5/15min 限流影響；唔會改 production 安全設定。

## 涵蓋範圍（25 個測試）

### `auth.spec.ts`
- 未登入 redirect、`/setup` 已關閉、無效重設連結
- 密碼錯誤白話訊息
- 忘記密碼 → 開發模式重設連結 → 密碼不一致 → 更新密碼 → 重新登入

### `owner-flow.spec.ts`（老闆完整流程，含 5 個行外人任務）
- Dashboard 白話卡片（帳目總數／帳目防改檢查／最近一筆帳）、角色白話、鎖住功能
- 3 步 checklist：報告、防改檢查自動打勾；全部完成後消失（冇「歡迎」字眼）
- **Task 1**：記一筆帳（3 步引導、借貸白話、平衡即時提示、草稿儲存＋雲端備份、編輯草稿、正式入帳、結果頁）
- **Task 2**：搵最近一筆帳（Dashboard／帳目紀錄／明細展開）
- **Task 3**：作廢錯帳（取消 → 確認對話框 → 已作廢 → 報表即時反映）
- **Task 4**：睇公司賺幾多（報告：資產負債表、損益表、現金流量表）
- **Task 5**：確認帳目有冇被人改過（帳目防改檢查）
- 未入帳草稿刪除確認

### `security.spec.ts`（OWASP）
- 安全 headers（CSP、X-Frame-Options、nosniff、Referrer-Policy、冇 X-Powered-By）
- CSRF 同源檢查（跨站 Origin 呼叫 API 403）
- 登入 open redirect 防護
- ADMIN 邀請 OWNER 權限提升防護（UI + API）
- MFA confirmEnable 防繞過（自選 secret 被拒）
- `/api/health` 正常 + 未簽章呼叫整合 API 回 401 統一 error envelope

### `roles-mobile.spec.ts`
- 管理員：邀請同事（建立連結、一次性提示、列表、接受邀請頁、無效連結）
- 新用戶接受邀請（錯帳號被拒、原子接受、自動登入、連結一次性）
- 老闆：同事帳號凍結／解凍、唔可以凍結自己、操作紀錄中文
- 會計：角色顯示、管理功能鎖住、直接入管理頁會 redirect
- 只可睇：角色顯示、可讀帳目、管理功能鎖住
- 付款與訂閱（停用原因白話）、登入雙重認證（密碼錯誤、開始設定、未確認不啟用）
- 選擇公司、登出、未登入保護
- 手機 390px：抽屜選單、底部導覽、無橫向溢出、返回原頁唔會誤開抽屜
- 現有 LAC demo 唯讀檢查

## 真人易用性測試（建議另外做）

Playwright 只證明流程行得通；要真係知行外人明唔明，搵 2–3 位唔識會計嘅同事，
唔好提示佢哋，只講 5 個任務，目標 5/5 成功、每個 < 1 分鐘：

1. 「公司銀行收到客戶 $1,000，幫我記低。」
2. 「搵返最新一筆帳，講吓係咩事。」
3. 「呢筆帳入錯咗，幫我取消佢（唔好刪走歷史）。」
4. 「公司呢個月賺定蝕？賺／蝕幾多？」
5. 「點知啲帳有冇被人偷偷改過？」

記錄邊一步卡住、睇錯邊個字，再針對嗰個位置改文案。
