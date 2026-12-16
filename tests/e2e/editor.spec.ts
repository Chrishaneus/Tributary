import { expect, test } from "@playwright/test";

/** Uncaught errors in the page during the current test. */
let pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("starts with a trigger → Claude → output workflow", async ({ page }) => {
  await expect(page.locator(".wf-node .wf-node-label")).toHaveText(["Manual trigger", "Claude", "Output"]);
});

test("loads a preset, edits a node and runs it to the end", async ({ page }) => {
  await page.getByRole("button", { name: /Support ticket triage/ }).click();
  await expect(page.locator(".wf-node")).toHaveCount(7);
  await expect(page.locator(".wf-name")).toHaveValue("Support ticket triage");

  // Rename the If node from its settings panel.
  await page.locator(".wf-node", { hasText: "Is urgent?" }).click();
  await page.locator(".inspector input").first().fill("Urgent check");
  await expect(page.locator(".wf-node", { hasText: "Urgent check" })).toHaveCount(1);

  // Run with mocked Claude. The mock repeats the prompt, which contains "URGENT", so the urgent branch runs.
  await page.getByRole("button", { name: "▶ Run", exact: true }).click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".wf-node.status-success")).toHaveCount(5);
  await expect(page.locator(".wf-node.status-skipped")).toHaveCount(2);
  await expect(page.locator(".result")).toHaveCount(1);
  await expect(page.locator(".result pre")).toContainText("[mock claude-opus-5-5]");
});

test("adds a node from the palette", async ({ page }) => {
  await page.locator(".palette-item", { hasText: "HTTP request" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await expect(page.locator(".inspector-kind")).toHaveText("HTTP request");
});

test("saves, reopens and deletes a workflow", async ({ page }) => {
  await page.locator(".wf-name").fill("E2E workflow");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".list li")).toHaveText([/E2E workflow/]);

  await page.reload();
  await page.locator(".list li button.link", { hasText: "E2E workflow" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("E2E workflow");

  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".list li button.icon").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});
