import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("Delete removes the selected node from the canvas, but not from a button in the panel", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.locator(".inspector").getByRole("button").first().focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await expect(page.locator(".wf-node")).toHaveCount(3);

  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".wf-node")).toHaveCount(2);
});

test("Ctrl+C copies selected text, and the node once one is clicked", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.locator(".inspector .hint").first().selectText();

  const selected = await page.evaluate(() => String(getSelection()));

  await page.keyboard.press("Control+c");
  expect(selected.length).toBeGreaterThan(10);
  expect((await page.evaluate(() => navigator.clipboard.readText())).trim()).toBe(selected.trim());

  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.keyboard.press("Control+c");
  await expect(page.locator(".status-text")).toHaveText("Copied 1 node");
});
