import { MCP_FILE } from "../../playwright.config";
import { expect, test } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";

// A workflow file saved by an earlier version: its Claude node has no provider or fallback model, and its
// Teams node only a webhook. The editor must open it with those settings at their defaults.
const file = path.join(path.dirname(MCP_FILE), "workflows", "old-format.json");
const workflow = {
  id: "old-format",
  name: "Saved before providers",
  description: "",
  nodes: [
    {
      id: "t",
      type: "workflow",
      position: { x: 0, y: 0 },
      data: { kind: "trigger", label: "Start", config: { sampleInput: "hi" } },
    },
    {
      id: "c",
      type: "workflow",
      position: { x: 280, y: 0 },
      data: {
        kind: "claude",
        label: "Old Claude",
        config: { model: "claude-opus-5-5", prompt: "Echo {{input}}", effort: "low" },
      },
    },
    {
      id: "teams",
      type: "workflow",
      position: { x: 560, y: 0 },
      data: { kind: "teams", label: "Old Teams", config: { text: "{{input}}", webhookSecret: "TEAMS_WEBHOOK_URL" } },
    },
  ],
  edges: [
    { id: "e1", source: "t", target: "c" },
    { id: "e2", source: "c", target: "teams" },
  ],
};

test.afterEach(async () => {
  await rm(file, { force: true });
});

test("a workflow saved by an earlier version opens, with newer settings at their defaults", async ({ page }) => {
  await writeFile(file, JSON.stringify(workflow));
  const errors: string[] = [];

  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("tab", { name: /^Workflows/ }).click();
  await page
    .getByRole("button", { name: /Saved before providers/ })
    .first()
    .click();
  await expect(page.locator(".wf-node", { hasText: "Old Claude" })).toBeVisible();
  await expect(page.locator(".wf-node", { hasText: "Old Claude" })).toContainText("claude-opus-5-5");
  await page.locator(".wf-node", { hasText: "Old Teams" }).click();
  await expect(page.locator(".inspector").getByLabel("Send with")).toHaveText("A channel's webhook");
  expect(errors).toEqual([]);
});
