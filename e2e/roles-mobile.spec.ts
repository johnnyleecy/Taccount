import { expect, test } from "@playwright/test";
import { login, settleMain, sidebarLink, vtext } from "./helpers";
import { PW_PASSWORD } from "./db";

test.describe("角色權限、管理功能、付款、雙重認證、公司切換同手機導覽", () => {
  test("管理員：邀請同事（建立連結、列表、接受邀請頁、無效連結）", async ({ page }) => {
    await login(page, "pw-admin@test.local", PW_PASSWORD);
    await expect(page.locator("aside select option")).toHaveText([
      "Playwright 測試公司（管理員）",
    ]);

    await sidebarLink(page, "邀請同事");
    await expect(page.getByRole("heading", { name: "邀請同事（成員邀請）" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "建立同事邀請" })).toBeVisible();

    await page.locator('main:visible input[type="email"]').fill("pw-invitee@test.local");
    await page.locator("main:visible form select").selectOption({ label: "會計（可以記帳）" });
    await page.getByRole("button", { name: "建立邀請連結（7 日內有效）" }).click();
    await expect(vtext(page, /✅ 已建立邀請連結/)).toBeVisible();

    const linkText = (
      await vtext(page, /http:\/\/localhost:3001\/invite\//).innerText()
    ).trim();
    expect(linkText).toMatch(/\/invite\/[A-Za-z0-9_-]+/);

    const row = page.locator("tbody tr").filter({ hasText: "pw-invitee@test.local" });
    await expect(row).toContainText("會計");
    await expect(row).toContainText("等對方接受");

    const path = new URL(linkText).pathname;
    await page.goto(path);
    await expect(page.getByText("pw-invitee@test.local")).toBeVisible();
    await expect(page.getByText("會計", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "建立帳號並加入" })).toBeVisible();

    await page.goto("/invite/invalid-token-xyz");
    await expect(page.getByText("邀請連結無效")).toBeVisible();
  });

  test("老闆：同事帳號凍結／解凍、唔可以凍結自己、操作紀錄中文", async ({ page }) => {
    await login(page, "pw-owner@test.local", PW_PASSWORD);
    await sidebarLink(page, "同事帳號");
    await expect(page.getByRole("heading", { name: "同事帳號（用戶管理）" })).toBeVisible();

    const rowsText = await page.locator("tbody tr").allInnerTexts();
    expect(rowsText.join("\n")).toContain("老闆・管理員");
    expect(rowsText.join("\n")).toContain("管理員");
    expect(rowsText.join("\n")).toContain("會計");
    expect(rowsText.join("\n")).toContain("只可睇");

    const accountantRow = page
      .locator("tbody tr")
      .filter({ hasText: "pw-accountant@test.local" });
    await accountantRow.getByRole("button", { name: "凍結帳號" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("凍結帳號 pw-accountant@test.local？");
    await expect(dialog).toContainText("對方會即刻無法登入");
    await dialog.getByRole("button", { name: "確認凍結帳號" }).click();
    await expect(
      page.getByText("✅ 已凍結 pw-accountant@test.local，對方會即刻無法登入。"),
    ).toBeVisible();
    await expect(accountantRow).toContainText("已凍結");
    await expect(accountantRow.getByRole("button", { name: "解凍帳號" })).toBeVisible();

    await accountantRow.getByRole("button", { name: "解凍帳號" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("解凍帳號 pw-accountant@test.local？");
    await dialog.getByRole("button", { name: "確認解凍帳號" }).click();
    await expect(
      page.getByText("✅ 已解凍 pw-accountant@test.local，對方可以再次登入。"),
    ).toBeVisible();
    await expect(accountantRow).toContainText("正常");

    // 唔可以凍結自己：白話錯誤訊息
    const ownerRow = page.locator("tbody tr").filter({ hasText: "pw-owner@test.local" });
    await ownerRow.getByRole("button", { name: "凍結帳號" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "確認凍結帳號" }).click();
    await expect(page.getByText("唔可以凍結自己嘅帳號")).toBeVisible();
    await expect(ownerRow).toContainText("正常");

    await sidebarLink(page, "操作紀錄");
    await expect(page.getByRole("heading", { name: "操作紀錄（審計日誌）" })).toBeVisible();
    await expect(vtext(page, "凍結帳號", { exact: true }).first()).toBeVisible();
    await expect(vtext(page, "解凍帳號", { exact: true }).first()).toBeVisible();
  });

  test("會計：角色顯示「會計」、管理功能鎖住、直接入管理頁會返 Dashboard", async ({ page }) => {
    await login(page, "pw-accountant@test.local", PW_PASSWORD);
    await expect(page.locator("aside select option")).toHaveText([
      "Playwright 測試公司（會計）",
    ]);
    await expect(page.locator("aside").getByRole("link", { name: "帳目紀錄" })).toBeVisible();
    await expect(page.locator("aside").getByText("同事帳號", { exact: true })).toBeVisible();
    await expect(page.locator("aside").getByRole("link", { name: "同事帳號" })).toHaveCount(0);
    await expect(page.locator("aside").getByRole("link", { name: "邀請同事" })).toHaveCount(0);
    await expect(page.locator("aside").getByRole("link", { name: "操作紀錄" })).toHaveCount(0);

    for (const path of [
      "/dashboard/admin/users",
      "/dashboard/admin/invites",
      "/dashboard/admin/audit",
    ]) {
      await page.goto(path);
      await page.waitForURL("**/dashboard");
      await expect(
        page.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" }),
      ).toBeVisible();
    }
  });

  test("只可睇：角色顯示「只可睇」，可讀帳目但管理功能鎖住", async ({ page }) => {
    await login(page, "pw-viewer@test.local", PW_PASSWORD);
    await expect(page.locator("aside select option")).toHaveText([
      "Playwright 測試公司（只可睇）",
    ]);
    await sidebarLink(page, "帳目紀錄");
    await expect(page.getByRole("heading", { name: "帳目紀錄" })).toBeVisible();
    await expect(vtext(page, /共 \d+ 筆帳目，每筆都有防改紀錄。/)).toBeVisible();
    await expect(page.locator("aside").getByRole("link", { name: "同事帳號" })).toHaveCount(0);
  });

  test("付款與訂閱 + 登入雙重認證：白話文案、停用原因、密碼錯誤白話", async ({ page }) => {
    await login(page, "pw-owner@test.local", PW_PASSWORD);
    await sidebarLink(page, "付款與訂閱");
    await expect(page.getByRole("heading", { name: "付款與訂閱" })).toBeVisible();
    await expect(vtext(page, "已生效")).toBeVisible();
    await expect(
      vtext(page, "系統未設定付款功能（Stripe），暫時未能付款，請聯絡管理員。"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "更新付款方式" })).toBeDisabled();

    await sidebarLink(page, "登入雙重認證");
    await expect(page.getByRole("heading", { name: "登入雙重認證（MFA）" })).toBeVisible();
    await expect(vtext(page, "未開啟")).toBeVisible();
    await page.locator("main:visible").getByPlaceholder("先輸入而家嘅密碼").fill("wrong-password");
    await page.locator("main:visible").getByRole("button", { name: "開始設定雙重認證" }).click();
    await expect(vtext(page, "密碼唔啱，請再試")).toBeVisible();

    await page.locator("main:visible").getByPlaceholder("先輸入而家嘅密碼").fill(PW_PASSWORD);
    await page.locator("main:visible").getByRole("button", { name: "開始設定雙重認證" }).click();
    await expect(vtext(page, /用手機驗證器 App/)).toBeVisible();
    await expect(page.locator("main:visible").getByPlaceholder("輸入驗證器顯示嘅 6 位數字")).toBeVisible();
    await expect(page.locator("main:visible").getByRole("button", { name: "確認並開啟雙重認證" })).toBeDisabled();
    await expect(vtext(page, "進階：用連結匯入（otpauth URI）")).toBeVisible();
    await page.reload();
    await expect(vtext(page, "未開啟")).toBeVisible();
  });

  test("選擇公司 + 登出", async ({ page }) => {
    await login(page, "pw-owner@test.local", PW_PASSWORD);
    await page.goto("/dashboard/select-company");
    await expect(page.getByRole("heading", { name: "選擇公司" })).toBeVisible();
    await expect(page.getByText("PW · 角色：老闆・管理員")).toBeVisible();
    await page.locator("main:visible").getByRole("button", { name: /Playwright 測試公司/ }).click();
    await page.waitForURL("**/dashboard");
    await settleMain(page);
    await expect(
      page.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" }),
    ).toBeVisible();

    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.locator("aside").getByRole("button", { name: "登出帳號" }).click();
    await page.waitForURL("**/login**");
    await page.goto("/dashboard");
    await page.waitForURL("**/login**");
    await expect(page.locator('input[type="email"]')).toBeVisible();
  });

  test("手機 390px：抽屜選單、底部導覽、無橫向溢出", async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: "http://localhost:3001",
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await login(page, "pw-owner@test.local", PW_PASSWORD);

    await expect(page.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.getByRole("button", { name: "開啟導覽選單" }).click();
    const drawer = page.getByRole("dialog", { name: "導覽選單" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: "記一筆帳" })).toBeVisible();
    await expect(drawer.getByText("未入帳草稿（只存呢部機）")).toBeVisible();
    await drawer.getByRole("link", { name: "記一筆帳" }).click();
    await page.waitForURL("**/dashboard/entries/new");
    await expect(drawer).toHaveCount(0);

    await page.getByRole("link", { name: "主頁" }).click();
    await page.waitForURL("**/dashboard");
    await settleMain(page);
    await page.getByRole("button", { name: "設定" }).click();
    await expect(page.getByRole("dialog", { name: "導覽選單" })).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "導覽選單" }).getByRole("link", { name: "報告" }),
    ).toBeVisible();

    await context.close();
  });


  test("受邀新用戶接受邀請：已登入其他帳號會被拒；新 context 可完成接受並自動登入", async ({
    page,
    browser,
  }) => {
    await login(page, "pw-admin@test.local", PW_PASSWORD);
    await sidebarLink(page, "邀請同事");
    await page.locator('main:visible input[type="email"]').fill("pw-newbie@test.local");
    await page.locator("main:visible form select").selectOption({ label: "會計（可以記帳）" });
    await page.locator("main:visible").getByRole("button", { name: "建立邀請連結（7 日內有效）" }).click();
    await expect(vtext(page, /✅ 已建立邀請連結/)).toBeVisible();
    const linkText = (
      await vtext(page, /http:\/\/localhost:3001\/invite\//).innerText()
    ).trim();
    const invitePath = new URL(linkText).pathname;

    // 已登入但係另一個帳號：唔可以代收邀請
    await page.goto(invitePath);
    await expect(page.getByText("pw-newbie@test.local")).toBeVisible();
    await page.locator("main input").first().fill("代收測試");
    await page.locator('main input[type="password"]').fill(PW_PASSWORD);
    await page.getByRole("button", { name: "建立帳號並加入" }).click();
    await expect(page.getByText("請先登出，再用受邀嘅電郵登入")).toBeVisible();

    // 新 context（未登入）用邀請連結建立帳號並自動登入
    const ctx2 = await browser.newContext({
      baseURL: "http://localhost:3001",
      viewport: { width: 1440, height: 1000 },
    });
    const page2 = await ctx2.newPage();
    await page2.goto(invitePath);
    await page2.locator("main input").first().fill("新同事");
    await page2.locator('main input[type="password"]').fill(PW_PASSWORD);
    await page2.getByRole("button", { name: "建立帳號並加入" }).click();
    await page2.waitForURL("**/dashboard", { timeout: 30_000 });
    await expect(
      page2.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" }),
    ).toBeVisible();
    await expect(page2.locator("aside select option")).toHaveText([
      "Playwright 測試公司（會計）",
    ]);
    // 邀請連結一次性：再用會失敗
    await ctx2.close();
    const ctx3 = await browser.newContext({ baseURL: "http://localhost:3001" });
    const page3 = await ctx3.newPage();
    await page3.goto(invitePath);
    await expect(page3.getByText("此邀請已被使用")).toBeVisible();
    await ctx3.close();
  });

  test("現有 LAC demo：唯讀檢查（登入、公司名、白話導覽）", async ({ page }) => {
    await login(page, "luxebagbag@gmail.com", "Ok85408540");
    await expect(page.locator("aside select option")).toContainText("政行助手（老闆・管理員）");
    await expect(page.locator("main:visible").getByText("帳目總數", { exact: true })).toBeVisible();
    await expect(page.locator("main:visible").getByText("帳目防改檢查", { exact: true })).toBeVisible();
    await expect(page.locator("aside").getByRole("link", { name: "帳目紀錄" })).toBeVisible();
  });
});
