import { expect, test } from "@playwright/test";
import { login } from "./helpers";
import { PW_PASSWORD } from "./db";

test.describe("登入、未登入保護、忘記／重設密碼流程", () => {
  test("未登入會 redirect 去登入頁；/setup 已關閉；無效重設連結有白話提示", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL("**/login**");
    await expect(page.locator('input[type="email"]')).toBeVisible();

    await page.goto("/setup");
    await page.waitForURL("**/login**");

    await page.goto("/reset-password/not-a-real-token");
    await expect(page.getByText("重設連結無效")).toBeVisible();
    await expect(page.getByRole("link", { name: "重新申請" })).toBeVisible();
  });

  test("密碼錯誤顯示白話訊息，唔會登入", async ({ page }) => {
    await page.goto("/login");
    await page.locator('input[type="email"]').fill("pw-owner@test.local");
    await page.locator('input[type="password"]').first().fill("wrong-password");
    await page.getByRole("button", { name: "登入", exact: true }).click();
    await expect(page.getByText("電郵或密碼錯誤", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("忘記密碼 → 開發模式重設連結 → 密碼不一致提示 → 更新密碼成功 → 重新登入", async ({
    page,
  }) => {
    await page.goto("/forgot-password");
    await expect(page.getByRole("heading", { name: "忘記密碼" })).toBeVisible();
    await page.locator('input[type="email"]').fill("pw-owner@test.local");
    await page.getByRole("button", { name: "寄出重設連結" }).click();

    const devLinkAnchor = page.locator('a[href*="/reset-password/"]');
    await expect(devLinkAnchor).toBeVisible();
    const href = await devLinkAnchor.getAttribute("href");
    expect(href).toBeTruthy();

    const resetPath = new URL(href!, "http://localhost:3001").pathname;
    await page.goto(resetPath);
    await expect(page.getByRole("heading", { name: "重設密碼" })).toBeVisible();
    await expect(page.getByText("pw-owner@test.local")).toBeVisible();

    await page.getByPlaceholder("新密碼（至少 8 位）").fill(PW_PASSWORD);
    await page.getByPlaceholder("確認新密碼").fill("Different123!");
    await page.getByRole("button", { name: "更新密碼" }).click();
    await expect(page.getByText("兩次輸入的密碼不一致")).toBeVisible();

    await page.getByPlaceholder("確認新密碼").fill(PW_PASSWORD);
    await page.getByRole("button", { name: "更新密碼" }).click();
    await page.waitForURL("**/login?reset=done");
    await expect(page.getByText("✅ 密碼已重設，請用新密碼登入。")).toBeVisible();

    // 用重設後密碼登入
    await page.locator('input[type="email"]').fill("pw-owner@test.local");
    await page.locator('input[type="password"]').first().fill(PW_PASSWORD);
    await page.getByRole("button", { name: "登入", exact: true }).click();
    await page.waitForURL("**/dashboard");
    await expect(
      page.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" }),
    ).toBeVisible();

    // 再用一次登入 helper 驗證密碼冇被改壞
    await page.context().clearCookies();
    await login(page, "pw-owner@test.local", PW_PASSWORD);
  });
});
