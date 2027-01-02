import { openPreset, showTab } from "./sidebar";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

// Right-click menus outside the canvas: on a saved workflow in the sidebar, and on a run in History.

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

const menu = (page: Page) => page.getByRole("menu");
const item = (
  page: import("@playwright/test").Page,
  name: string,
) => page.getByRole("menuitem", { name });

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("a run in History can be run again with its input, and its input copied", async ({ page }) => {
  await openPreset(page, "Summarize text");
  await page.locator(".wf-name").fill("List menus test");
  await page.getByLabel("Run input").fill("first input");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await page.getByLabel("Run input").fill("something else");

  await page
    .getByRole("button", {
      name: "History",
      exact: true,
    })
    .click();
  await expect(page.locator(".runs li")).toHaveCount(1);
  await page.locator(".runs li .run-link").click({ button: "right" });
  await expect(menu(page)).toHaveAttribute("aria-label", "Run menu");
  await expect(item(page, "Copy its error")).toBeDisabled();
  await item(page, "Copy its input").click();
  await expect(page.locator(".status-text")).toContainText("Copied the run's input");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("first input");

  await page.locator(".runs li .run-link").click({ button: "right" });
  await item(page, "Run again with its input").click();
  await expect(page.getByLabel("Run input")).toHaveValue("first input");
  await expect(page.locator(".runs li")).toHaveCount(2);

  // The saved workflow's menu: duplicate opens a copy, delete asks and deletes.
  await showTab(page, "Workflows");
  const saved = page.locator(".list li .saved-name", { hasText: "List menus test" });

  await saved.click({ button: "right" });
  await expect(menu(page)).toHaveAttribute("aria-label", "List menus test menu");
  await expect(item(page, "Open")).toBeDisabled();
  await item(page, "Duplicate").click();
  await expect(page.locator(".wf-name")).toHaveValue("List menus test (copy)");

  page.once("dialog", (dialog) => dialog.accept());
  await saved.click({ button: "right" });
  await item(page, "Delete…").click();
  await expect(saved).toHaveCount(0);
});

test("a never-saved draft's menu opens or discards it", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "awa:draft:wf-menu-draft",
      JSON.stringify({
        workflow: { id: "wf-menu-draft", name: "Menu draft", description: "", nodes: [], edges: [] },
        savedAt: Date.now(),
      }),
    ),
  );

  await page.reload();
  await showTab(page, "Workflows");

  const draft = page.locator(".draft-name", { hasText: "Menu draft" });

  await draft.click({ button: "right" });
  await expect(menu(page)).toHaveAttribute("aria-label", "Menu draft draft menu");
  page.once("dialog", (dialog) => dialog.accept());
  await item(page, "Discard…").click();
  await expect(draft).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("awa:draft:wf-menu-draft"))).toBeNull();
});
