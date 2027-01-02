import { expect, test } from "@playwright/test";

const workflow = {
  name: "Approval error",
  nodes: [
    { id: "t", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "Start", config: { sampleInput: "draft" } } },
    {
      id: "a",
      position: { x: 280, y: 0 },
      data: { kind: "approval", label: "Check", config: { message: "Publish {{input}}?" } },
    },
    { id: "o", position: { x: 560, y: 0 }, data: { kind: "output", label: "Done", config: { label: "Done" } } },
  ],
  edges: [
    { id: "e1", source: "t", target: "a" },
    { id: "e2", source: "a", target: "o", sourceHandle: "approved" },
  ],
};

test("says so when an answer to an approval doesn't arrive, until it's given again", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "approval.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(workflow)),
  });
  await page.getByRole("button", { name: "▶ Run" }).first().click();

  const mine = page.locator(".approvals li", { hasText: "Approval error" });

  await expect(mine).toBeVisible();
  await page.route("**/api/approvals/*", (route) =>
    route.fulfill({
      status: 500,
      json: { message: "The server is busy." },
    }),
  );
  await mine.getByRole("button", { name: "Approve" }).click();

  const error = page.locator(".approval-error");

  await expect(error).toContainText("Check: your answer didn't arrive. The server is busy.");
  // The list has loaded again since.
  await page.waitForResponse("**/api/approvals");
  await expect(error).toBeVisible();

  await page.unroute("**/api/approvals/*");
  await mine.getByRole("button", { name: "Approve" }).click();
  await expect(error).toHaveCount(0);
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
});
