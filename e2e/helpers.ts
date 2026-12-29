import { expect, type Locator, type Page } from "@playwright/test";

/** 只揀畫面上可見嘅文字（Next.js 會保留舊頁面隱藏 DOM） */
export function vtext(
  scope: Page | Locator,
  text: string | RegExp,
  options?: { exact?: boolean },
): Locator {
  return scope.getByText(text, options).filter({ visible: true });
}

export async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  const emailInput = page.locator('input[type="email"]');
  await expect(emailInput).toBeVisible();
  await emailInput.fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await page.waitForURL("**/dashboard", { timeout: 30_000 });
  await expect(
    page.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" }),
  ).toBeVisible();
  await settleMain(page);
}

/** 等 Next.js 轉頁完成，確保舊頁面已由畫面移除 */
export async function settleMain(page: Page) {
  await expect
    .poll(async () => page.locator("main:visible").count(), { timeout: 15_000 })
    .toBe(1);
}

export async function sidebarLink(page: Page, name: string) {
  const link = page.locator("aside").getByRole("link", { name, exact: true });
  await expect(link).toBeVisible();
  const before = page.url();
  await link.click();
  await expect.poll(() => page.url()).not.toBe(before);
  await settleMain(page);
}
