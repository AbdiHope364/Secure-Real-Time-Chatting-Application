import { expect, test } from "@playwright/test";

const stamp = Date.now();
const testUser = {
  email: `e2e_${stamp}@example.com`,
  username: `e2e_${stamp}`,
  displayName: "E2E Tester",
  password: "StrongPassword123!",
};

test.describe("SecureChat E2E", () => {
  test("landing and privacy policy pages load cleanly", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "SecureChat" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create account" })).toBeVisible();

    await page.getByRole("link", { name: "Privacy Policy" }).click();
    await expect(page.getByRole("heading", { name: "Privacy Policy" })).toBeVisible();
  });

  test("register, persist session via HttpOnly cookie, update settings, restrict moderation, and delete account", async ({
    page,
  }) => {
    await page.goto("/register");
    await page.getByLabel("Email").fill(testUser.email);
    await page.getByLabel("Username").fill(testUser.username);
    await page.getByLabel("Display name").fill(testUser.displayName);
    await page.getByLabel("Password").fill(testUser.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/chat$/, { timeout: 10_000 });
    await expect(page.getByText("Live")).toBeVisible();
    await expect(page.getByText(testUser.displayName)).toBeVisible();

    // Verify no tokens are persisted in localStorage
    const storedKeys = await page.evaluate(() => Object.keys(window.localStorage));
    expect(storedKeys).not.toContain("securechat_access_token");
    expect(storedKeys).not.toContain("securechat_refresh_token");

    // Reload stays authenticated via HttpOnly refresh cookie
    await page.reload();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByText(testUser.displayName)).toBeVisible();

    // Standard user cannot access moderation queue
    await page.goto("/moderation");
    await expect(page.getByRole("heading", { name: "Access Restricted" })).toBeVisible();

    // Settings: update display name, accept consent, and delete account via inline confirmation
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await page.getByLabel("Display name").fill("E2E Updated");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Display name updated.")).toBeVisible();

    await page.getByRole("button", { name: "Accept v1.0" }).click();
    await expect(page.locator(".success-text")).toHaveText("Privacy policy v1.0 accepted.");

    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByRole("button", { name: "Yes, delete my account" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("seeded moderator can sign in and view moderation dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("mod@securechat.local");
    await page.getByLabel("Password").fill(process.env.SEED_DEFAULT_PASSWORD ?? "SecureChat123!");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/chat$/);
    await page.goto("/settings");
    await page.getByRole("link", { name: "Moderation" }).click();

    await expect(page).toHaveURL(/\/moderation$/);
    await expect(page.getByRole("heading", { name: "Moderation & Audit" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reports Queue" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent Audit Logs" })).toBeVisible();
  });
});
