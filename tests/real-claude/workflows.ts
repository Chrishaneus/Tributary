// What the real-Claude tests share: opening a workflow, running it and reading its results.
import { expect, type Page } from "@playwright/test";

export const MODEL = "claude-opus-5-5";

/** Opens a workflow in the editor by importing it, as a person would. */
export async function open(
  page: Page,
  workflow: object,
) {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "workflow.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(workflow)),
  });
  await expect(page.locator(".wf-name")).toHaveValue((workflow as { name: string }).name);
}

/** Runs the open workflow and waits for it to end; fails with the run's error if it didn't complete. */
export async function run(page: Page) {
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  const last = page.locator(".log li").last();

  await expect(last).toHaveText(/Run complete|Run stopped/, { timeout: 170_000 });
  const text = await last.textContent();

  expect(text, (await page.locator(".log").textContent()) ?? "").toMatch(/Run complete/);
}

export const result = (
  page: Page,
  label: string,
) => page.locator(".result", { hasText: label }).locator("pre");

export const trigger = (sampleInput: string) => ({
  id: "t",
  position: { x: 0, y: 0 },
  data: { kind: "trigger", label: "Start", config: { sampleInput } },
});

export const output = (
  id: string,
  y = 0,
) => ({
  id,
  position: { x: 600, y },
  data: { kind: "output", label: id, config: { label: id } },
});
