import { PASSWORD_PORT } from "../../playwright.config";
import { expect, test } from "@playwright/test";

const BASE = `http://localhost:${PASSWORD_PORT}`;

test("asks for the password, then opens the editor, and signs out", async ({ page }) => {
  await page.goto(BASE + "/");
  await expect(page).toHaveURL(`${BASE}/login?next=%2F`);

  await page.locator('input[name="password"]').fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".error-text")).toHaveText("That password isn't right.");

  await page.locator('input[name="password"]').fill("e2e-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${BASE}/`);
  await expect(page.locator(".wf-node")).toHaveCount(3);

  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${BASE}/login`);
  await page.goto(BASE + "/");
  await expect(page).toHaveURL(/\/login/);
});

test("refuses API calls without signing in", async ({ request }) => {
  expect((await request.get(`${BASE}/api/workflows`)).status()).toBe(401);
});

test("sends a Content Security Policy", async ({ request }) => {
  const response = await request.get(`${BASE}/login`);
  const policyHeader = response.headers()["content-security-policy"];

  expect(policyHeader).toContain("script-src 'self'");
  expect(policyHeader).toContain("frame-ancestors 'none'");
});

test("signs in when opened at 127.0.0.1", async ({ page }) => {
  const base = BASE.replace("localhost", "127.0.0.1");

  await page.goto(base + "/");
  await page.locator('input[name="password"]').fill("e2e-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${base}/`);
});
