import { expect, test } from "@playwright/test";

const LONG = `The disk is full. ${"Free some space on it, then save again. ".repeat(4)}`.trim();

for (const width of [1440, 1000, 700]) {
  test(`a failed save is shown whole at ${width} pixels wide, and stays until it's dismissed`, async ({ page }) => {
    await page.setViewportSize({
      width,
      height: 800,
    });
    await page.goto("/");
    await expect(page.locator(".wf-node")).toHaveCount(3);
    await page.route("**/api/workflows/*", (route) =>
      route.fulfill({
        status: 500,
        json: { message: LONG },
      }),
    );
    await page.getByLabel("Workflow name").fill("Not saved");
    await page.keyboard.press("Control+s");

    const message = page.locator(".status-text");

    await expect(message).toHaveText(`Save failed: ${LONG}`);
    await expect(message).toBeInViewport({ ratio: 1 });
    expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expect(page.locator(".dirty")).toBeInViewport({ ratio: 1 });

    // Longer than a message that goes by itself.
    await page.waitForTimeout(3500);
    await expect(message).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(message).toBeEmpty();
  });
}

test("the workflow's name leaves room in the top bar", async ({ page }) => {
  await page.goto("/");

  const name = await page.getByLabel("Workflow name").boundingBox();

  expect(name?.width).toBeLessThanOrEqual(300);
});
