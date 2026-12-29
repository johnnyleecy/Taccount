import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { login, settleMain, sidebarLink, vtext } from "./helpers";
import { PW_PASSWORD } from "./db";

test.describe.configure({ mode: "serial" });

test.describe("PW 老闆完整流程（1、3、4、5、8 改版 + 使用流程）", () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: "http://localhost:3001",
      viewport: { width: 1440, height: 1000 },
    });
    page = await context.newPage();
    await login(page, "pw-owner@test.local", PW_PASSWORD);
  });

  test.afterAll(async () => {
    await context.close();
  });

  test("1) 空公司 Dashboard：帳目總數、防改檢查、最近一筆帳用白話；checklist 三步未完成", async () => {
    await expect(page.getByText("左右對數（借＝貸）")).toBeVisible();
    await expect(page.getByText("0 筆紀錄，暫時冇發現被人改過")).toBeVisible();
    await expect(page.getByText("仲未有帳目紀錄。", { exact: true })).toBeVisible();
    await expect(page.locator("aside select option")).toHaveText([
      "Playwright 測試公司（老闆・管理員）",
    ]);

    for (const label of [
      "公司概覽",
      "記一筆帳",
      "帳目紀錄",
      "未入帳草稿（只存呢部機）",
      "帳目總數對唔對",
      "報告",
      "帳目防改檢查",
      "同事帳號",
      "操作紀錄",
      "付款與訂閱",
      "登入雙重認證",
    ]) {
      await expect(page.locator("aside").getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    // OWNER 唔可以邀請同事：見到但鎖住，唔係連結
    await expect(page.locator("aside").getByText("邀請同事", { exact: true })).toBeVisible();
    await expect(page.locator("aside").getByRole("link", { name: "邀請同事", exact: true })).toHaveCount(0);

    const checklist = page.getByTestId("onboarding-checklist");
    await expect(checklist).toBeVisible();
    await expect(checklist).not.toContainText("歡迎");
    await expect(page.getByTestId("checklist-entry")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("checklist-report")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("checklist-verify")).toHaveAttribute("data-done", "false");
  });

  test("2) Task 2 + 5：睇報告空狀態，返 Dashboard checklist 第 2 步自動打勾", async () => {
    await sidebarLink(page, "報告");
    await expect(page.getByRole("heading", { name: "報告（財務報表）" })).toBeVisible();
    await expect(page.getByText("呢個月未有帳目紀錄，記返一筆先有數睇。")).toBeVisible();
    await expect(
      page.locator("main:visible").getByRole("link", { name: "記一筆帳" }),
    ).toBeVisible();

    await sidebarLink(page, "公司概覽");
    await expect(page.getByTestId("checklist-report")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-entry")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("checklist-verify")).toHaveAttribute("data-done", "false");
  });

  test("3) Task 5：帳目總數對唔對 + 帳目防改檢查（0 筆），checklist 第 3 步自動打勾", async () => {
    await sidebarLink(page, "帳目總數對唔對");
    await expect(page.getByRole("heading", { name: "帳目總數對唔對（試算表）" })).toBeVisible();
    await expect(page.getByText("呢個月未有帳目紀錄。", { exact: true }).first()).toBeVisible();

    await sidebarLink(page, "帳目防改檢查");
    await expect(page.getByRole("heading", { name: "帳目防改檢查（防竄改校驗）" })).toBeVisible();
    await page.getByRole("button", { name: "重新檢查全部分錄" }).click();
    await expect(
      page.getByText("✅ 通過 — 已檢查 0 筆帳目，暫時冇發現被人改過"),
    ).toBeVisible();
    await expect(page.getByText(/起始防改碼：/)).toBeVisible();

    await sidebarLink(page, "公司概覽");
    await expect(page.getByTestId("checklist-verify")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-entry")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("onboarding-checklist")).toBeVisible();
  });

  test("4) Task 1：記一筆帳（驗證、平衡提示、草稿、編輯、正式入帳）", async () => {
    await sidebarLink(page, "記一筆帳");
    await expect(page.getByRole("heading", { name: /記一筆帳/ })).toBeVisible();
    await expect(page.getByText("1 幾時、做乜")).toBeVisible();
    await expect(page.getByText("2 錢去邊、錢從邊嚟")).toBeVisible();
    await expect(page.getByText("3 核對後入帳")).toBeVisible();
    await expect(page.getByText(/例：公司收到客戶 \$1,000/)).toBeVisible();

    // 空白提交：白話驗證錯誤
    await page.getByRole("button", { name: "確認入帳（過帳）" }).click();
    await expect(page.getByText("請寫低呢筆帳係做乜")).toBeVisible();
    await expect(page.getByText("請揀呢筆錢關邊個會計科目").first()).toBeVisible();
    const balance = page.getByTestId("entry-form-balance");
    await expect(balance).toContainText("請填入金額（借方＝錢去邊；貸方＝錢從邊嚟）");

    await page.locator('input[type="date"]').fill("2026-12-29");
    await page.getByPlaceholder(/10 月辦公室租金/).fill("Playwright 銀行收款");
    await page.getByLabel("第 1 行會計科目").selectOption({ label: "銀行存款（資產）" });
    await page.getByLabel("第 1 行借方（錢去邊）").fill("1234.56");
    await page.getByLabel("第 2 行會計科目").selectOption({ label: "銷貨收入（收入）" });
    await page.getByLabel("第 2 行貸方（錢從邊嚟）").fill("1000");

    await expect(balance).toContainText("✗ 仲爭 $234.56：請補返去貸方（錢從邊嚟）");
    await page.getByRole("button", { name: "確認入帳（過帳）" }).click();
    await expect(balance).toContainText("✗ 仲爭 $234.56：請補返去貸方（錢從邊嚟）");
    await expect(page).toHaveURL(/\/dashboard\/entries\/new/);

    await page.getByLabel("第 2 行貸方（錢從邊嚟）").fill("1234.56");
    await expect(balance).toContainText("✓ 左右對數（借＝貸）");

    // 儲存未入帳草稿（本地 + 加密雲端備份）
    await page.getByRole("button", { name: "儲存未入帳草稿" }).click();
    await expect(page.getByRole("status").filter({ hasText: /已存做未入帳草稿/ })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: /並加密備份到雲端 ✅/ }),
    ).toBeVisible();

    // 草稿頁：同步 + 編輯草稿
    await sidebarLink(page, "未入帳草稿（只存呢部機）");
    await expect(page.getByRole("heading", { name: "未入帳草稿（只存呢部機）" })).toBeVisible();
    await expect(page.getByText("Playwright 銀行收款")).toBeVisible();
    await page.getByRole("button", { name: "同步草稿到雲端（加密）" }).click();
    await expect(page.getByText(/✅ 同步完成：/)).toBeVisible();
    await page.getByRole("link", { name: "編輯草稿" }).click();
    await page.waitForURL("**/dashboard/entries/new?draft=*");
    await expect(page.getByRole("heading", { name: "編輯未入帳草稿" })).toBeVisible();
    await expect(page.getByPlaceholder(/10 月辦公室租金/)).toHaveValue("Playwright 銀行收款");
    await expect(page.getByLabel("第 1 行會計科目")).toHaveValue("1102");
    await expect(page.getByTestId("entry-form-balance")).toContainText("✓ 左右對數（借＝貸）");

    // 正式入帳
    await page.getByRole("button", { name: "確認入帳（過帳）" }).click();
    await expect(page.getByRole("heading", { name: "✅ 已入帳" })).toBeVisible();
    await expect(page.getByText(/已正式寫入帳簿，可以喺「帳目紀錄」睇到/)).toBeVisible();
    await expect(page.getByText(/防改紀錄碼（hash 鏈）/)).toBeVisible();

    await page.getByRole("button", { name: "前往帳目紀錄" }).click();
    await page.waitForURL("**/dashboard/entries");
    await settleMain(page);
    await expect(page.getByRole("heading", { name: "帳目紀錄" })).toBeVisible();
    await expect(page.getByText("共 1 筆帳目，每筆都有防改紀錄。")).toBeVisible();
    const row = page.locator("tbody tr").filter({ hasText: "Playwright 銀行收款" }).first();
    await expect(row).toContainText("已入帳");
    await expect(row).toContainText("$1,234.56");

    // 草稿已轉正式 → 草稿頁清空；Dashboard checklist 全部完成後消失
    await sidebarLink(page, "未入帳草稿（只存呢部機）");
    await expect(page.getByText("未有未入帳草稿。")).toBeVisible();
    await sidebarLink(page, "公司概覽");
    const main = () => page.locator("main:visible");
    await expect(vtext(main(), "$1,234.56").first()).toBeVisible();
    await expect(vtext(main(), /Playwright 銀行收款/).first()).toBeVisible();
    await expect(page.getByTestId("onboarding-checklist")).toHaveCount(0);
  });

  test("5) Task 2 + 4：帳目明細、帳目總數對唔對、公司賺定蝕報告", async () => {
    await sidebarLink(page, "帳目紀錄");
    await expect(page.getByRole("heading", { name: "帳目紀錄" })).toBeVisible();
    const main = () => page.locator("main:visible");
    await expect(vtext(main(), "Playwright 銀行收款")).toBeVisible();
    await main().getByRole("button", { name: "睇明細" }).click();
    await expect(vtext(main(), "銀行存款", { exact: true })).toBeVisible();
    await expect(vtext(main(), "銷貨收入", { exact: true })).toBeVisible();
    await expect(vtext(main(), /上一筆防改碼：/)).toBeVisible();
    await expect(vtext(main(), "借方（錢去邊）", { exact: true })).toBeVisible();
    await expect(vtext(main(), "貸方（錢從邊嚟）", { exact: true })).toBeVisible();
    await main().getByRole("button", { name: "收起明細" }).click();
    await expect(vtext(main(), /上一筆防改碼：/)).toHaveCount(0);

    await sidebarLink(page, "帳目總數對唔對");
    await expect(page.getByRole("heading", { name: "帳目總數對唔對（試算表）" })).toBeVisible();
    await expect(vtext(main(), "Playwright 銀行收款")).toBeVisible();
    await expect(vtext(main(), "✓ 左右對數").first()).toBeVisible();
    await vtext(main(), "每個科目嘅累計總數（截至呢個月）").click();
    await expect(vtext(page.locator("details[open]"), "銀行存款")).toBeVisible();

    await sidebarLink(page, "報告");
    await expect(page.getByRole("heading", { name: "報告（財務報表）" })).toBeVisible();
    await expect(vtext(main(), "公司資產同欠款（資產負債表）")).toBeVisible();
    await expect(vtext(main(), "公司賺定蝕（損益表）")).toBeVisible();
    await expect(vtext(main(), "現金出入（現金流量表）")).toBeVisible();
    await expect(vtext(main(), "賺 $1,234.56")).toBeVisible();
    await expect(vtext(main(), /✓ 帳目整體對數/)).toBeVisible();
    await expect(vtext(main(), /✓ 現金數對得上/)).toBeVisible();
  });

  test("6) Task 3：作廢錯帳（先取消、再確認）；報表即時反映", async () => {
    await sidebarLink(page, "帳目紀錄");
    await expect(page.getByRole("heading", { name: "帳目紀錄" })).toBeVisible();
    const main = () => page.locator("main:visible");
    await main().getByRole("button", { name: "作廢呢筆帳" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("作廢呢筆帳 #001？");
    await expect(dialog).toContainText("原本嘅防改紀錄會保留");
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(vtext(main(), "已入帳", { exact: true })).toBeVisible();

    await main().getByRole("button", { name: "作廢呢筆帳" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "確認作廢呢筆帳" }).click();
    await expect(vtext(main(), "✅ 已作廢帳目 #001，帳目總數同防改檢查已更新。")).toBeVisible();
    await expect(vtext(main(), "已作廢", { exact: true })).toBeVisible();
    await expect(main().getByRole("button", { name: "作廢呢筆帳" })).toHaveCount(0);

    await sidebarLink(page, "帳目總數對唔對");
    await expect(vtext(main(), "已作廢（唔計入合計）")).toBeVisible();

    await sidebarLink(page, "報告");
    await expect(page.getByRole("heading", { name: "報告（財務報表）" })).toBeVisible();
    await expect(vtext(main(), "呢個月未有帳目紀錄，記返一筆先有數睇。")).toBeVisible();

    await sidebarLink(page, "帳目防改檢查");
    await main().getByRole("button", { name: "重新檢查全部分錄" }).click();
    await expect(
      vtext(main(), "✅ 通過 — 已檢查 1 筆帳目，暫時冇發現被人改過"),
    ).toBeVisible();

    await sidebarLink(page, "公司概覽");
    await expect(vtext(main(), "已作廢").first()).toBeVisible();
    await expect(page.getByTestId("onboarding-checklist")).toHaveCount(0);
  });

  test("7) 未入帳草稿：刪除草稿確認對話框", async () => {
    await sidebarLink(page, "記一筆帳");
    const main = () => page.locator("main:visible");
    await main().getByPlaceholder(/10 月辦公室租金/).fill("Playwright 刪除草稿測試");
    await main().getByRole("button", { name: "儲存未入帳草稿" }).click();
    await expect(main().getByRole("status").filter({ hasText: /已存做未入帳草稿/ })).toBeVisible();

    await sidebarLink(page, "未入帳草稿（只存呢部機）");
    await expect(vtext(main(), "Playwright 刪除草稿測試")).toBeVisible();
    await main().getByRole("button", { name: "刪除草稿" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("刪除草稿？");
    await dialog.getByRole("button", { name: "確認刪除草稿" }).click();
    await expect(vtext(main(), "✅ 已刪除草稿")).toBeVisible();
    await expect(vtext(main(), "未有未入帳草稿。")).toBeVisible();
  });
});
