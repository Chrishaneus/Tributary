import {
  expect,
  test,
  type Page,
} from "@playwright/test";

// Right-click menus on the canvas: for a node, a selection, a connection and the empty canvas.

let pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

/** A node on the canvas by its exact label (text matches would also find "Classify" for "If"). */
const node = (
  page: Page,
  label: string,
) => page.locator(".wf-node").filter({ has: page.locator(".wf-node-label", { hasText: new RegExp(`^${label}$`) }) });
const menu = (page: Page) => page.getByRole("menu");
const item = (
  page: Page,
  name: string | RegExp,
) => page.getByRole("menuitem", { name });

test("a node's menu duplicates it, and the copy can be undone", async ({ page }) => {
  await node(page, "Claude").click({ button: "right" });
  await expect(menu(page)).toHaveAttribute("aria-label", "Claude menu");
  await item(page, /^Duplicate/).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator(".wf-node")).toHaveCount(4);

  // The copy is unconnected: the three original connections remain.
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(2);

  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled(); // the copy is recorded
  await page.keyboard.press("Control+z");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("a node's menu deletes it with its connections, and disconnects", async ({ page }) => {
  await node(page, "Claude").click({ button: "right" });
  await item(page, /^Disconnect/).click();
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(0);
  await expect(page.locator(".wf-node")).toHaveCount(3);

  await node(page, "Claude").click({ button: "right" });
  await expect(item(page, /^Disconnect/)).toBeDisabled();
  await item(page, /^Delete/).click();
  await expect(page.locator(".wf-node")).toHaveCount(2);
});

test("a node's menu renames it on the canvas", async ({ page }) => {
  await node(page, "Claude").click({ button: "right" });
  await item(page, /^Rename/).click();

  const field = page.getByRole("textbox", { name: "Node name" });

  await expect(field).toBeFocused();
  await field.fill("Summarise");
  await field.press("Enter");
  await expect(node(page, "Summarise")).toHaveCount(1);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Summarise");

  // Escape keeps the old name; F2 starts renaming the selected node.
  await node(page, "Summarise").click();
  await page.keyboard.press("F2");
  await page.getByRole("textbox", { name: "Node name" }).fill("Something else");
  await page.keyboard.press("Escape");
  await expect(node(page, "Summarise")).toHaveCount(1);
});

test("a node's menu copies and pastes, adds a connected node after it, and switches on its error branch", async ({
  page,
}) => {
  await node(page, "Claude").click({ button: "right" });
  await expect(item(page, /^Paste/)).toBeDisabled();
  await item(page, /^Copy\s*Ctrl\+C$/).click();
  await node(page, "Claude").first().click({ button: "right" });
  await item(page, /^Paste/).click();
  await expect(page.locator(".wf-node")).toHaveCount(4);

  await node(page, "Manual trigger").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add node after" }).click();
  await item(page, "Template").click();
  await expect(page.locator(".wf-node")).toHaveCount(5);
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(3);
  await expect(page.locator(".inspector-kind")).toHaveText("Template");

  await node(page, "Template").click({ button: "right" });
  await page.getByRole("menuitem", { name: "If it fails" }).click();
  await page.getByRole("menuitemradio", { name: "Go down an error branch" }).click();
  await expect(node(page, "Template").locator(".wf-handle-label.error-branch")).toHaveText("error");
});

test("a node with several outputs asks which one to add after", async ({ page }) => {
  await page
    .locator(".palette-item")
    .filter({ has: page.locator("strong", { hasText: /^If$/ }) })
    .click();
  await node(page, "If").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add node after" }).click();
  await expect(page.getByRole("menuitem", { name: 'From "true"' })).toBeVisible();
  await page.getByRole("menuitem", { name: 'From "false"' }).click();
  await item(page, "Template").click();
  await expect(node(page, "Template")).toHaveCount(1);
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(3);
});

test("a selection's menu acts on every selected node", async ({ page }) => {
  await node(page, "Manual trigger").click();
  await node(page, "Claude").click({ modifiers: ["Control"] });
  await node(page, "Claude").click({ button: "right" });
  await expect(menu(page)).toHaveAttribute("aria-label", "Selection menu");
  await item(page, "Duplicate 2 nodes").click();
  await expect(page.locator(".wf-node")).toHaveCount(5);

  // The connection between the two copies comes along.
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(3);

  await page.keyboard.press("Control+a");
  await node(page, "Output").click({ button: "right" });
  await item(page, "Delete 5 nodes").click();
  await expect(page.locator(".wf-node")).toHaveCount(0);
});

test("the keyboard duplicates the selection and opens its menu", async ({ page }) => {
  await node(page, "Claude").click();
  await page.keyboard.press("Control+d");
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
});

test("a connection's menu inserts a node in it, or deletes it", async ({ page }) => {
  const firstEdge = page.locator(".svelte-flow__edge").first();

  await firstEdge.click({
    button: "right",
    force: true,
  });
  await expect(menu(page)).toHaveAttribute("aria-label", "Connection menu");
  await page.getByRole("menuitem", { name: "Insert node" }).click();
  await item(page, "Template").click();
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(3);

  await page.locator(".svelte-flow__edge").first().click({
    button: "right",
    force: true,
  });
  await item(page, "Delete connection").click();
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(2);
});

test("the canvas menu adds a node where it was opened, pastes there, and selects all", async ({ page }) => {
  const pane = page.locator(".svelte-flow__pane");

  await pane.click({
    button: "right",
    position: { x: 100, y: 120 },
  });
  await expect(menu(page)).toHaveAttribute("aria-label", "Canvas menu");
  await expect(item(page, /^Paste here/)).toBeDisabled();
  await page.getByRole("menuitem", { name: "Add node here" }).click();
  await item(page, "Wait").click();
  await expect(page.locator(".wf-node")).toHaveCount(4);

  const added = await node(page, "Wait").boundingBox();
  const canvas = await pane.boundingBox();

  expect(Math.abs(added!.x - (canvas!.x + 100))).toBeLessThan(30);
  expect(Math.abs(added!.y - (canvas!.y + 120))).toBeLessThan(30);

  await node(page, "Wait").click();
  await page.keyboard.press("Control+c");
  await pane.click({
    button: "right",
    position: { x: 450, y: 120 },
  });
  await item(page, /^Paste here/).click();
  await expect(page.locator(".wf-node")).toHaveCount(5);

  const pasted = await node(page, "Wait").last().boundingBox();

  expect(Math.abs(pasted!.x - (canvas!.x + 450))).toBeLessThan(30);

  await pane.click({
    button: "right",
    position: { x: 20, y: 20 },
  });
  await item(page, /^Select all/).click();
  await expect(page.locator(".svelte-flow__node.selected")).toHaveCount(5);
});

/** Node types with items of their own, as titled in the palette. */
const WITH_OWN_ITEMS = [
  "Manual trigger",
  "Claude",
  "Agent",
  "Classify",
  "Switch",
  "If",
  "HTTP request",
  "Browser",
  "RSS feed",
  "Git",
  "Code",
  "Call workflow",
  "Wait",
  "Slack message",
  "Discord message",
  "Teams message",
  "Telegram",
  "WhatsApp",
  "Messenger",
  "Viber",
  "Email",
];

const paletteItem = (
  page: Page,
  title: string,
) => page.locator(".palette-item").filter({ has: page.locator("strong", { hasText: new RegExp(`^${title}$`) }) });

test("every kind of node has a menu, with a section of its own items where it has some", async ({ page }) => {
  // It goes through every kind, which takes most of the usual limit even when nothing else runs.
  test.slow();
  const titles = await page.locator(".palette-item strong").allTextContents();

  expect(titles.length).toBeGreaterThan(25);

  for (const title of titles) {
    await paletteItem(page, title).click();
    const added = page.locator(".svelte-flow__node.selected .wf-node");

    await added.click({ button: "right" });
    await expect(menu(page)).toBeVisible();

    const heading = menu(page)
      .locator(".menu-heading")
      .filter({ hasText: new RegExp(`^${title}$`) });

    await expect(heading, title).toHaveCount(WITH_OWN_ITEMS.includes(title) ? 1 : 0);

    // Delete it again, so the canvas doesn't fill up.
    await item(page, /^Delete/).click();
    await expect(page.locator(".wf-node")).toHaveCount(3);
  }
});

test("a node's own items change its settings, also from the ⋯ button in its settings", async ({ page }) => {
  await node(page, "Claude").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Effort" }).click();
  await page
    .getByRole("menuitemradio", {
      name: "High",
      exact: true,
    })
    .click();
  await node(page, "Claude").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Effort" }).click();
  await expect(
    page.getByRole("menuitemradio", {
      name: "High",
      exact: true,
    }),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await node(page, "Claude").click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Web search" }).click();
  await expect(page.getByLabel("Web search", { exact: true })).toBeChecked();
});

test.describe("with the clipboard", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("copies an HTTP request as curl, keeping secrets as placeholders", async ({ page }) => {
    await paletteItem(page, "HTTP request").click();
    await page.getByLabel("URL").fill("https://example.com/{{secret.PATH}}");
    await node(page, "HTTP request").click({ button: "right" });
    await item(page, "Copy as curl").click();
    await expect(page.locator(".status-text")).toContainText("Copied the curl command");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "curl 'https://example.com/{{secret.PATH}}'",
    );
  });
});

test("a messaging node sends a test message after asking where it goes", async ({ page }) => {
  await paletteItem(page, "Slack message").click();
  await page.getByLabel("Webhook URL secret").fill("E2E_UNSET_HOOK");
  await node(page, "Slack").click({ button: "right" });

  // The secret isn't set, so nothing is sent: the server says which secret is missing.
  const asked = page.waitForEvent("dialog").then(async (dialog) => {
    const text = dialog.message();

    await dialog.accept();
    return text;
  });

  await item(page, "Send a test message…").click();
  expect(await asked).toContain("Slack webhook in SECRET_E2E_UNSET_HOOK");
  await expect(page.locator(".status-text")).toContainText("The secret E2E_UNSET_HOOK isn't set");

  // Saying no sends nothing.
  let requests = 0;

  page.on("request", (request) => request.url().includes("/api/test-message") && requests++);
  page.once("dialog", (dialog) => dialog.dismiss());
  await node(page, "Slack").click({ button: "right" });
  await item(page, "Send a test message…").click();
  await expect(menu(page)).toHaveCount(0);
  expect(requests).toBe(0);
});

test("a Telegram node sends a test message once it says which chat", async ({ page }) => {
  await paletteItem(page, "Telegram").click();
  await page.getByLabel("Bot token secret").fill("E2E_UNSET_BOT");
  await node(page, "Telegram").click({ button: "right" });
  await expect(item(page, "Send a test message…")).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.getByLabel("Chat", { exact: true }).fill("42");
  await node(page, "Telegram").click({ button: "right" });
  const asked = page.waitForEvent("dialog").then(async (dialog) => {
    const text = dialog.message();

    await dialog.accept();
    return text;
  });

  await item(page, "Send a test message…").click();
  expect(await asked).toContain("the Telegram chat 42");
  await expect(page.locator(".status-text")).toContainText("The secret E2E_UNSET_BOT isn't set");
});

test("Edit code opens the Code node's settings at the code", async ({ page }) => {
  await paletteItem(page, "Code").click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await node(page, "Code").click({ button: "right" });
  await item(page, "Edit code").click();
  await expect(page.getByLabel("JavaScript")).toBeFocused();
});

test("a selection's Model submenu changes every Claude node at once, as one undo step", async ({ page }) => {
  // A second Claude node, after the first.
  await node(page, "Claude").click({ button: "right" });
  await item(page, /^Duplicate/).click();
  await expect(node(page, "Claude")).toHaveCount(2);

  const subtitles = page.locator(".wf-node .wf-node-sub");

  // Edits within 300 ms of each other are one undo step; wait until the duplicate is a step of its own.
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();

  await page.keyboard.press("Control+a");
  await node(page, "Output").click({ button: "right" });
  await item(page, "Model (2 nodes)").click();
  await expect(page.getByRole("menuitemradio", { name: /^Workflow default/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "Claude Haiku 5.5" }).click();
  await expect(subtitles.filter({ hasText: "claude-haiku-5-5" })).toHaveCount(2);

  // One undo puts both back.
  await page.locator(".svelte-flow__pane").click({ position: { x: 5, y: 5 } });

  // Straight away: an undo right after an edit undoes that edit.
  await page.keyboard.press("Control+z");
  await expect(subtitles.filter({ hasText: "claude-opus-5-5 (default)" })).toHaveCount(2);
});
