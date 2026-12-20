import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("an MCP tool node lists the server's tools and calls one in a run", async ({ page }) => {
  const inspector = page.locator(".inspector");
  const choose = async (label: string, option: string) => {
    await inspector.getByLabel(label, { exact: true }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };

  // Manual trigger → MCP tool → Output.
  for (const name of ["Claude", "Output"]) {
    await page.locator(".wf-node", { hasText: name }).click();
    await page.keyboard.press("Delete");
  }
  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "MCP tool" }).click();
  await expect(inspector.locator(".issues li.error")).toHaveText(["Pick an MCP server."]);

  await choose("Server", "test (local)");
  await choose("Tool", "echo");
  await expect(inspector.locator(".mcp-tool-description")).toHaveText("Repeats the text it's given.");
  await expect(inspector.locator(".mcp-params li")).toHaveText([/text\s+string, required: Text to repeat/]);
  await inspector.getByRole("button", { name: "Fill in from the tool" }).click();
  await expect(inspector.getByLabel("Arguments (JSON)")).toHaveValue('{\n  "text": "{{input}}"\n}');
  await expect(inspector.locator(".issues li")).toHaveCount(0);

  await page.locator(".palette-item", { hasText: "Output" }).click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.locator(".run-panel textarea").nth(1).fill("hello");
  await page.getByRole("button", { name: "▶ Run", exact: true }).click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".result pre")).toHaveText("echo: hello");
});

test("offers the servers from the MCP servers file", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "MCP tool" }).click();
  await page.locator(".inspector").getByLabel("Server", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["test (local)"]);
  await page.keyboard.press("Escape");
});

test("an Agent node can use an MCP server's tools", async ({ page }) => {
  for (const name of ["Claude", "Output"]) {
    await page.locator(".wf-node", { hasText: name }).click();
    await page.keyboard.press("Delete");
  }
  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "Agent" }).click();
  await page.locator(".inspector").getByLabel('Tools of the MCP server "test"').click();
  await page.locator(".inspector").getByLabel("HTTP requests (under this app's network rules)").click();
  await page.locator(".palette-item", { hasText: "Output" }).click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.locator(".run-panel textarea").nth(1).fill("say hi");
  await page.getByRole("button", { name: "▶ Run", exact: true }).click();
  // Claude is mocked in these tests: the mock agent lists the tools it was given.
  await expect(page.locator(".log")).toContainText(
    "mock agent: would use test__echo, test__add, test__fail, test__env",
  );
});
