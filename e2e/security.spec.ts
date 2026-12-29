import { expect, test } from "@playwright/test";
import { login, sidebarLink } from "./helpers";
import { PW_PASSWORD } from "./db";

test.describe("OWASP / 安全防護", () => {
  test("安全 headers：CSP、X-Frame-Options、nosniff、Referrer-Policy、冇 X-Powered-By", async ({
    page,
  }) => {
    const res = await page.request.get("/login");
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("object-src 'none'");
    expect(headers["content-security-policy"]).toContain("base-uri 'self'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("CSRF / 同源檢查：跨站 Origin 呼叫 state-changing API 會被 403 拒絕", async ({ page }) => {
    const evil = "https://evil.example";
    const switchRes = await page.request.post("/api/company/switch", {
      headers: { origin: evil },
      data: { companyId: "anything" },
    });
    expect(switchRes.status()).toBe(403);
    expect((await switchRes.json()).code).toBe("CSRF");

    const forgotRes = await page.request.post("/api/auth/forgot", {
      headers: { origin: evil },
      data: { email: "pw-owner@test.local" },
    });
    expect(forgotRes.status()).toBe(403);

    const inviteRes = await page.request.post("/api/invite/accept", {
      headers: { origin: evil },
      data: { token: "x" },
    });
    expect(inviteRes.status()).toBe(403);
  });

  test("登入 open redirect 防護：callbackUrl 指去外部網站會返 /dashboard", async ({ page }) => {
    await page.goto("/login?callbackUrl=https://evil.example/phish");
    await page.locator('input[type="email"]').fill("pw-owner@test.local");
    await page.locator('input[type="password"]').first().fill(PW_PASSWORD);
    await page.getByRole("button", { name: "登入", exact: true }).click();
    await page.waitForURL("**/dashboard");
    expect(new URL(page.url()).origin).toBe("http://localhost:3001");
    await expect(
      page.getByRole("heading", { level: 1, name: "claudecode_account Dashboard" }),
    ).toBeVisible();
  });

  test("權限提升防護：ADMIN 唔可以邀請 OWNER（UI 冇選項 + API 拒絕）", async ({ page }) => {
    await login(page, "pw-admin@test.local", PW_PASSWORD);
    await sidebarLink(page, "邀請同事");
    await expect(page.getByRole("heading", { name: "邀請同事（成員邀請）" })).toBeVisible();

    const optionTexts = await page.locator("main:visible form select option").allInnerTexts();
    expect(optionTexts.join("\n")).not.toContain("老闆");
    expect(optionTexts.filter((t) => t.includes("（"))).toHaveLength(3);

    const res = await page.request.post("/api/trpc/invite.create?batch=1", {
      data: {
        "0": {
          json: { email: "pw-owner-escalate@test.local", role: "OWNER" },
        },
      },
    });
    expect(res.ok()).toBeFalsy();
    const text = await res.text();
    expect(text).toMatch(/BAD_REQUEST|VALIDATION|INVALID|Zod/i);
    // 確認冇建立到 OWNER 邀請
    await page.reload();
    await expect(page.locator("tbody")).not.toContainText("pw-owner-escalate@test.local");
  });


  test("API 基本防線：/api/health 正常；未簽章呼叫整合 API 回 401 統一 error envelope", async ({
    page,
  }) => {
    const health = await page.request.get("/api/health");
    expect(health.status()).toBe(200);
    const healthBody = await health.json();
    expect(healthBody.checks.database).toBe("up");
    expect(health.headers()["cache-control"]).toContain("no-store");

    const integration = await page.request.get("/api/integration/v1/company");
    expect(integration.status()).toBe(401);
    const body = await integration.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(integration.headers()["cache-control"]).toContain("no-store");
  });

  test("MFA 設定防繞過：唔可以用自選 secret 直接 confirmEnable", async ({ page }) => {
    await login(page, "pw-owner@test.local", PW_PASSWORD);
    const res = await page.request.post("/api/trpc/mfa.confirmEnable?batch=1", {
      data: {
        "0": {
          json: {
            enrollmentToken: "fake-token.fake-signature",
            totp: "123456",
          },
        },
      },
    });
    expect(res.ok()).toBeFalsy();
    const text = await res.text();
    expect(text).toContain("設定已過期");
  });
});
