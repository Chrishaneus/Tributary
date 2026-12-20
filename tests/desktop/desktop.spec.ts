import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";

let app: ElectronApplication;
let page: Page;
let userData: string;

/** Starts the app (hidden) with the test's user-data folder and waits for the editor. */
async function launch() {
  app = await electron.launch({
    args: ["."],
    env: { ...process.env, MOCK_CLAUDE: "1", AWA_HIDDEN: "1", AWA_USER_DATA: userData, ANTHROPIC_API_KEY: "" },
  });
  page = await app.firstWindow();
  await expect(page.locator(".wf-node")).toHaveCount(3);
}

/** Closes the app the way the user would, by closing its window. */
async function closeWindow() {
  const closed = app.waitForEvent("close");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
}

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), "awa-desktop-"));
  await launch();
});

test.afterEach(async () => {
  await app.close().catch(() => {});
  await rm(userData, { recursive: true, force: true });
});

test("opens the editor signed in, and runs a workflow", async () => {
  expect(await page.title()).toBe("Tributary");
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

test("File → Settings opens the settings over the editor, which can add MCP servers there", async () => {
  await page.locator(".wf-name").fill("Not saved yet");
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!
      .items.find((m) => m.label === "File")!
      .submenu!.items.find((i) => i.label === "Settings…")!
      .click(),
  );
  await expect(page.getByRole("heading", { name: "MCP servers" })).toBeVisible();
  // The window is signed in with the launch password, so changes are allowed.
  await expect(page.getByRole("button", { name: "Add a server" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the editor" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Not saved yet");
});

test("closes a window with unsaved changes", async () => {
  await page.locator(".wf-name").fill("Not saved");
  await closeWindow();
});

test("reopens at the same address and offers the unsaved draft", async () => {
  const address = new URL(page.url()).origin;
  await page.locator(".wf-name").fill("Draft in the desktop app");
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("awa:draft:")).length))
    .toBe(1);
  await closeWindow();

  await launch();
  expect(new URL(page.url()).origin).toBe(address);
  const bar = page.getByRole("region", { name: "Unsaved draft" });
  await expect(bar).toContainText('Unsaved changes to "Draft in the desktop app"');
  await bar.getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Draft in the desktop app");
});

test("starts on another port when the last one is taken", async () => {
  const previous = Number(await readFile(path.join(userData, "server-port"), "utf8"));
  await closeWindow();
  // Another program now listens on that port.
  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(previous, "127.0.0.1", resolve));
  try {
    await launch();
    const port = Number(new URL(page.url()).port);
    expect(port).not.toBe(previous);
    expect(Number(await readFile(path.join(userData, "server-port"), "utf8"))).toBe(port);
  } finally {
    blocker.close();
  }
});

test("ignores a port file it can't use", async () => {
  await closeWindow();
  await writeFile(path.join(userData, "server-port"), "not a port\n");
  await launch();
  expect(new URL(page.url()).port).toMatch(/^\d+$/);
});
