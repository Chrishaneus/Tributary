import { expect, test } from "@playwright/test";

const templateNode = (
  id: string,
  label: string,
  template: string,
  x: number,
  y = 0,
) => ({
  id,
  position: { x, y },
  data: { kind: "template", label, config: { template } },
});

const workflow = {
  name: "Named inputs",
  nodes: [
    { id: "t", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "Start", config: { sampleInput: "x" } } },
    templateNode("greeting", "Greeting", "Hello", 300, -80),
    templateNode("name", "Name", "Ada", 300, 80),
    templateNode("join", "Join", "{{inputs.Greeting}}, {{inputs.Name}}!", 600),
    { id: "o", position: { x: 900, y: 0 }, data: { kind: "output", label: "Result", config: { label: "Result" } } },
  ],
  edges: [
    { id: "e1", source: "t", target: "greeting" },
    { id: "e2", source: "t", target: "name" },
    { id: "e3", source: "greeting", target: "join" },
    { id: "e4", source: "name", target: "join" },
    { id: "e5", source: "join", target: "o" },
  ],
};

test("a node with several inputs uses each by name, and the names follow renames", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "named.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(workflow)),
  });
  await expect(page.locator(".wf-node")).toHaveCount(5);

  const inspector = page.locator(".inspector");

  // The settings list the node's inputs by name.
  await page.locator(".wf-node", { hasText: "Join" }).click();
  await expect(inspector.locator(".placeholder-chip")).toHaveText(["{{inputs.Greeting}}", "{{inputs.Name}}"]);

  // Renaming an input updates the placeholder that named it.
  await page.locator(".wf-node", { hasText: "Name" }).click();
  await inspector.getByLabel("Name", { exact: true }).fill("Person");
  await page.locator(".wf-node", { hasText: "Join" }).click();
  await expect(inspector.getByLabel("Template")).toHaveValue("{{inputs.Greeting}}, {{inputs.Person}}!");
  await expect(page.locator(".issues li.error")).toHaveCount(0);

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".result pre")).toHaveText("Hello, Ada!");

  // A placeholder naming no connected node is an error.
  await page.locator(".wf-node", { hasText: "Join" }).click();
  await inspector.getByLabel("Template").fill("{{inputs.Nobody}}");
  await expect(page.locator(".issues li.error")).toContainText([
    '{{inputs.Nobody}}: no connected node is named "Nobody". Connected: "Greeting", "Person".',
  ]);
});

test("a node with two inputs of the same name still opens its settings", async ({ page }) => {
  const errors: string[] = [];
  const same = {
    ...workflow,
    nodes: workflow.nodes.map((node) =>
      node.id === "name" ? { ...node, data: { ...node.data, label: "Greeting" } } : node,
    ),
  };

  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "same.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(same)),
  });
  await page.locator(".wf-node", { hasText: "Join" }).click();

  await expect(page.locator(".inspector").getByLabel("Template")).toBeVisible();
  expect(errors).toEqual([]);
});
