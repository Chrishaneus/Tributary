import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";

let app: ElectronApplication;
let page: Page;
let userData: string;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), "awa-desktop-"));
  app = await electron.launch({
    args: ["."],
    env: { ...process.env, MOCK_CLAUDE: "1", AWA_HIDDEN: "1", AWA_USER_DATA: userData, ANTHROPIC_API_KEY: "" },
  });
  page = await app.firstWindow();
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test.afterEach(async () => {
  await app.close().catch(() => {});
  await rm(userData, { recursive: true, force: true });
});

test("opens the editor signed in, and runs a workflow", async () => {
  expect(await page.title()).toMatch(/AI Workflow/);
  await page.locator("#run-input").fill("hello from the desktop");
  await page.getByRole("button", { name: "▶ Run", exact: true }).click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".result pre")).toContainText("[mock");
});

test("saves workflows in the user-data folder", async () => {
  await page.locator(".wf-name").fill("Desktop saved");
  await page.keyboard.press("Control+s");
  await expect.poll(async () => readdir(path.join(userData, "data", "workflows")).catch(() => [])).toHaveLength(1);
});

test("the server refuses requests that don't come from the window", async () => {
  const url = new URL(page.url()).origin;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  // A request without the window's session cookie, as another program on this machine would send.
  const res = await fetch(`${url}/api/workflows`, { redirect: "manual" });
  expect([302, 303, 401]).toContain(res.status);
});

test("sends links to other sites to the default browser instead of opening them in the app", async () => {
  // While hidden, the app records such links instead of opening a browser.
  await page.evaluate(() => window.open("https://example.com/docs"));
  await expect
    .poll(() => app.evaluate(() => (globalThis as { openedLinks?: string[] }).openedLinks))
    .toEqual(["https://example.com/docs"]);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test("closes a window with unsaved changes", async () => {
  await page.locator(".wf-name").fill("Not saved");
  const closed = app.waitForEvent("close");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
});
