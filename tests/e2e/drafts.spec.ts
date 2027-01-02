import { showTab } from "./sidebar";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

/** By this long after an edit its draft has been written, if it's going to be. */
const DRAFT_WRITTEN_MS = 1500;

/** Uncaught errors in the page during the current test. */
let pageErrors: string[] = [];
/** Workflows a test saved, deleted after it. */
let savedIds: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  savedIds = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test.afterEach(async ({ page }) => {
  // From the page, like the app: SvelteKit refuses a DELETE that comes without the page's Origin.
  for (const id of savedIds) {
    const status = await page.evaluate(
      async (id) => (await fetch(`/api/workflows/${id}`, { method: "DELETE" })).status,
      id,
    );
    expect(status).toBeLessThan(300);
  }

  expect(pageErrors).toEqual([]);
});

/** The drafts kept in the page's localStorage, by workflow name. */
const draftNames = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("awa:draft:"))
      .map((key) => (JSON.parse(localStorage.getItem(key)!) as { workflow: { name: string } }).workflow.name)
      .sort(),
  );

const bar = (page: Page) => page.getByRole("region", { name: "Unsaved draft" });

async function saveAs(
  page: Page,
  name: string,
): Promise<string> {
  await page.locator(".wf-name").fill(name);
  const response = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.url().includes("/api/workflows/"),
  );

  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();

  const { id } = (await (await response).json()) as { id: string };

  savedIds.push(id);
  await expect(page.locator(".dirty")).toHaveCount(0);

  return id;
}

test("keeps unsaved changes as a draft and restores them after a reload", async ({ page }) => {
  await expect(bar(page)).toHaveCount(0);
  await page.locator(".wf-name").fill("Draft of a new workflow");
  await page.locator(".wf-node", { hasText: "Output" }).click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".wf-node")).toHaveCount(2);
  await expect.poll(() => draftNames(page)).toEqual(["Draft of a new workflow"]);

  // No warning dialog: the beforeunload prompt is skipped for reloads Playwright starts.
  await page.reload();
  await expect(page.locator(".wf-name")).toHaveValue("Untitled workflow");
  await expect(bar(page)).toContainText('Unsaved changes to "Draft of a new workflow" from');
  await bar(page).getByRole("button", { name: "Restore" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator(".wf-name")).toHaveValue("Draft of a new workflow");
  await expect(page.locator(".wf-node")).toHaveCount(2);

  // A workflow that was never saved stays unsaved, so its draft is still kept.
  await expect(page.locator(".dirty")).toBeVisible();

  await page.reload();
  await expect(bar(page)).toContainText("Draft of a new workflow");
  await bar(page).getByRole("button", { name: "Restore" }).click();
  await saveAs(page, "Draft of a new workflow");
  await expect.poll(() => draftNames(page)).toEqual([]);
  await page.reload();
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expect(bar(page)).toHaveCount(0);
});

test("discards a draft, then offers the next one", async ({ page }) => {
  // Two drafts, as if from two tabs that were closed without saving.
  await page.evaluate(() => {
    const draft = (
      id: string,
      name: string,
      savedAt: number,
    ) =>
      localStorage.setItem(
        `awa:draft:${id}`,
        JSON.stringify({
          workflow: { id, name, description: "", nodes: [], edges: [] },
          savedAt,
        }),
      );

    draft("wf-older", "Older draft", Date.now() - 60_000);
    draft("wf-newer", "Newer draft", Date.now());
  });

  await page.reload();
  await expect(bar(page)).toContainText("Newer draft");
  await bar(page).getByRole("button", { name: "Discard" }).click();
  await expect(bar(page)).toContainText("Older draft");
  await bar(page).getByRole("button", { name: "Discard" }).click();
  await expect(bar(page)).toHaveCount(0);
  expect(await draftNames(page)).toEqual([]);
  await page.reload();
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expect(bar(page)).toHaveCount(0);
});

test("offers a saved workflow's draft when it's opened, and Undo goes back to the saved copy", async ({ page }) => {
  const id = await saveAs(page, "Saved with a draft");

  await page.locator(".wf-name").fill("Saved with a draft, edited");
  await expect.poll(() => draftNames(page)).toEqual(["Saved with a draft, edited"]);

  await page.clock.install();
  await page.reload();
  await showTab(page, "Workflows");
  await page.locator(".list li .saved-name", { hasText: "Saved with a draft" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Saved with a draft");
  await expect(bar(page)).toContainText("This workflow has unsaved changes from");
  await expect(bar(page)).not.toContainText("saved again");

  // While the offer is open, the draft on offer isn't overwritten.
  await page.clock.fastForward(DRAFT_WRITTEN_MS);
  expect(await draftNames(page)).toEqual(["Saved with a draft, edited"]);

  await bar(page).getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Saved with a draft, edited");
  await expect(page.locator(".dirty")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Saved with a draft");
  await expect(page.locator(".dirty")).toHaveCount(0);
  await expect.poll(() => draftNames(page)).toEqual([]);

  // Saved again elsewhere after the draft was made: the bar says so.
  await page.locator(".wf-name").fill("Saved with a draft, edited again");
  await expect.poll(() => draftNames(page)).toEqual(["Saved with a draft, edited again"]);

  const copy = await (await page.request.get(`/api/workflows/${id}`)).json();

  await page.request.put(`/api/workflows/${id}`, { data: { ...copy, description: "Changed in another tab" } });
  await page.reload();
  await showTab(page, "Workflows");
  await page.locator(".list li .saved-name", { hasText: "Saved with a draft" }).click();
  await expect(bar(page)).toContainText("It was saved again after that");

  // Saving now keeps what's on screen and drops the draft.
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(bar(page)).toHaveCount(0);
  await expect.poll(() => draftNames(page)).toEqual([]);
});

test("lists drafts in the sidebar: marks saved workflows that have one, and lists never-saved ones", async ({
  page,
}) => {
  await saveAs(page, "Saved, then edited");
  await page.locator(".wf-name").fill("Saved, then edited, more");
  await expect.poll(() => draftNames(page)).toEqual(["Saved, then edited, more"]);

  // Two drafts of workflows that were never saved, as if from tabs closed without saving.
  await page.evaluate(() => {
    const draft = (
      id: string,
      name: string,
      savedAt: number,
    ) =>
      localStorage.setItem(
        `awa:draft:${id}`,
        JSON.stringify({
          workflow: { id, name, description: "", nodes: [], edges: [] },
          savedAt,
        }),
      );

    draft("wf-never-a", "Never saved A", Date.now() - 60_000);
    draft("wf-never-b", "Never saved B", Date.now() - 120_000);
  });

  await page.reload();
  await showTab(page, "Workflows");

  const unsavedList = page.getByRole("list", { name: "Unsaved drafts" });

  await expect(unsavedList.locator("li .draft-name")).toContainText(["Never saved A", "Never saved B"]);

  const savedRow = page.locator(".list li", { has: page.locator(".saved-name", { hasText: "Saved, then edited" }) });

  await expect(savedRow.locator(".draft-badge")).toHaveText("draft");

  // Clicking a never-saved draft opens it as unsaved changes; the open one leaves the list.
  await unsavedList.locator(".draft-name", { hasText: "Never saved A" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Never saved A");
  await expect(page.locator(".dirty")).toBeVisible();
  await expect(unsavedList.locator("li")).toHaveCount(1);

  // Discarding one asks first, then deletes it.
  page.once("dialog", (dialog) => dialog.accept());
  await unsavedList.getByRole("button", { name: "Discard the draft Never saved B" }).click();
  await expect(unsavedList).toHaveCount(0);
  expect(await draftNames(page)).toEqual(["Never saved A", "Saved, then edited, more"]);

  // Opening the marked workflow offers its draft; discarding it removes the mark.
  page.once("dialog", (dialog) => dialog.accept());
  await savedRow.locator(".saved-name").click();
  await expect(bar(page)).toContainText("This workflow has unsaved changes from");
  await bar(page).getByRole("button", { name: "Discard" }).click();
  await expect(savedRow.locator(".draft-badge")).toHaveCount(0);
});

test("deleting a workflow deletes its draft", async ({ page }) => {
  await saveAs(page, "Deleted with its draft");
  await page.locator(".wf-name").fill("Deleted with its draft, edited");
  await expect.poll(() => draftNames(page)).toEqual(["Deleted with its draft, edited"]);
  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li", { hasText: "Deleted with its draft" }).locator(".delete-saved").click();
  await expect(page.locator(".list li", { hasText: "Deleted with its draft" })).toHaveCount(0);
  expect(await draftNames(page)).toEqual([]);
});

test("turning drafts off deletes them and keeps no more", async ({ page }) => {
  await page.locator(".wf-name").fill("Not kept");
  await expect.poll(() => draftNames(page)).toEqual(["Not kept"]);

  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitemcheckbox", { name: "Keep unsaved drafts" }).click();
  expect(await draftNames(page)).toEqual([]);
  await page.clock.install();
  await page.locator(".wf-name").fill("Still not kept");
  await page.clock.fastForward(DRAFT_WRITTEN_MS);
  expect(await draftNames(page)).toEqual([]);

  // The choice stays after a reload.
  await page.reload();
  await expect(bar(page)).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Keep unsaved drafts" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.getByRole("menuitemcheckbox", { name: "Keep unsaved drafts" }).click();
  await page.locator(".wf-name").fill("Kept again");
  await expect.poll(() => draftNames(page)).toEqual(["Kept again"]);
});

test("keeps the last edit when the page closes right after it", async ({ page }) => {
  await page.locator(".wf-name").fill("Edited just before closing");
  // Reloading at once, before the usual one-second pause: the draft is written as the page goes away.
  await page.reload();
  await expect(bar(page)).toContainText("Edited just before closing");
});
