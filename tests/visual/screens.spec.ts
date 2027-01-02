// Screenshots of the main screens, compared with the ones in __screenshots__. See
// playwright.visual.config.ts for how to run and update them.
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

/** Parts that change from run to run (times, and a new node's random id) are covered before comparing. */
const changing = (page: Page) => [
  page.locator(".log li > span:first-child, .log summary > span:first-child"),
  page.locator(".inspector .hint", { hasText: /^id:/ }).locator("code"),
];

/** Fit-to-view runs after the nodes appear: waits until all of them are in view. */
async function fitted(page: Page) {
  for (const node of await page.locator(".wf-node").all()) {
    await expect(node).toBeInViewport({ ratio: 0.99 }); // not 1: sizes are rounded
  }
}

async function openEditor(page: Page) {
  // A fixed time, so the run log's times (covered, but as wide as their text) don't change the picture
  // with the time of day. Timers still run.
  await page.clock.setFixedTime(new Date("2026-06-15T10:30:00"));
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await fitted(page);
}

async function openPreset(
  page: Page,
  name: string,
  nodes: number,
) {
  await page.getByRole("tab", { name: /^Workflows/ }).click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.locator(".wf-node")).toHaveCount(nodes);
  await fitted(page);
  // "Loaded preset …" goes after a moment, and would otherwise be in some pictures and not in others.
  await expect(page.locator(".status-text")).toBeEmpty();
}

test("a new workflow in the editor", async ({ page }) => {
  await openEditor(page);
  await expect(page).toHaveScreenshot("editor-new.png", { mask: changing(page) });
});

test("a preset with a node's settings open", async ({ page }) => {
  await openEditor(page);
  await openPreset(page, "Support ticket triage", 7);
  await page.locator(".wf-node", { hasText: "Classify urgency" }).click();
  await expect(page.locator(".inspector")).toBeVisible();
  await expect(page).toHaveScreenshot("editor-inspector.png", { mask: changing(page) });
});

test("the path a finished run took", async ({ page }) => {
  await openEditor(page);
  await openPreset(page, "Support ticket triage", 7);
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot("editor-run-path.png", { mask: changing(page) });
});

test("the workflows tab with its presets", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: /^Workflows/ }).click();
  await expect(page.locator("aside").first()).toHaveScreenshot("sidebar-workflows.png", { mask: changing(page) });
});

test("the whole Nodes tab", async ({ page }) => {
  await openEditor(page);
  // High enough for every group, so nothing is scrolled out of the picture.
  await page.setViewportSize({
    width: 1440,
    height: 3600,
  });
  await expect(page.locator(".palette-item").last()).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator(".sidebar")).toHaveScreenshot("sidebar-nodes.png");
});

test("an Agent's settings", async ({ page }) => {
  await openEditor(page);
  await page.locator(".palette-item", { hasText: "Agent" }).click();
  const inspector = page.locator(".inspector");

  await inspector.getByLabel("Read web pages in a browser").click();
  await inspector.getByLabel("Read GitHub, GitLab and Phabricator").click();
  await inspector.getByRole("button", { name: "Limits on HTTP requests and pages" }).click();
  await page.setViewportSize({
    width: 1440,
    height: 2400,
  });
  await expect(inspector.getByRole("button", { name: "Delete node" })).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator(".panel")).toHaveScreenshot("agent-settings.png", { mask: changing(page) });
});

test("the Workflow menu", async ({ page }) => {
  await openEditor(page);
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page).toHaveScreenshot("menu-workflow.png", { mask: changing(page) });
});

test("a node's right-click menu", async ({ page }) => {
  await openEditor(page);
  await page.locator(".wf-node").nth(1).click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page).toHaveScreenshot("menu-node.png", { mask: changing(page) });
});

test("the settings page", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "MCP servers" })).toBeVisible();
  await expect(page).toHaveScreenshot("settings.png", {
    fullPage: true,
    mask: changing(page),
  });
});
