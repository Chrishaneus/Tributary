import { CREATE_SAMPLE, runDatabaseNode } from "../database-run.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

let app: ElectronApplication;
let page: Page;
let userData: string;

/**
 * Starts the app (hidden) with the test's user-data folder and waits for the editor. Not from the project's folder,
 * whose data is the developer's own.
 */
async function launch(cwd = userData) {
  app = await electron.launch({
    args: [process.cwd()],
    cwd,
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
  await rm(userData, {
    recursive: true,
    force: true,
  });
});

test("opens the editor signed in, and runs a workflow", async () => {
  expect(await page.title()).toBe("Tributary");
  await page.locator("#run-input").fill("hello from the desktop");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".result pre")).toContainText("[mock");
});

test("refuses the camera, the location and notifications, but can copy text", async () => {
  const states = await page.evaluate(async () => {
    const stateOf = async (name: string) => (await navigator.permissions.query({ name: name as PermissionName })).state;

    return [await stateOf("camera"), await stateOf("geolocation"), await stateOf("notifications")];
  });

  expect(states).toEqual(["denied", "denied", "denied"]);
  // Rejects when copying is refused.
  await page.evaluate(() => navigator.clipboard.writeText("copied"));
});

test("saves workflows in the user-data folder", async () => {
  await page.locator(".wf-name").fill("Desktop saved");
  await page.keyboard.press("Control+s");
  await expect.poll(async () => readdir(path.join(userData, "data", "workflows")).catch(() => [])).toHaveLength(1);
});

test("keeps connected accounts in the user-data folder, with those from where it used to keep them", async () => {
  const startedFrom = path.join(userData, "started-from");
  const old = path.join(startedFrom, "data", "accounts.json");
  const accounts = JSON.stringify({
    "reddit:1": {
      provider: "reddit",
      id: "1",
      name: "Connected before",
      tokens: { accessToken: "token" },
      connectedAt: "2026-01-01T00:00:00.000Z",
    },
  });

  await closeWindow();
  await mkdir(path.dirname(old), { recursive: true });
  await writeFile(old, accounts);
  await launch(startedFrom);

  const listed = () => page.evaluate(async () => (await fetch("/api/accounts")).text());

  expect(await listed()).toContain("Connected before");
  expect(await readFile(old, "utf8")).toBe(accounts);

  // From then on it doesn't matter where the app is started from.
  await closeWindow();
  await launch();
  expect(await listed()).toContain("Connected before");
});

test("doesn't read a .env in the folder it's started from, only the one in the user-data folder", async () => {
  const startedFrom = path.join(userData, "other-project");

  await closeWindow();
  await mkdir(startedFrom, { recursive: true });
  await writeFile(path.join(startedFrom, ".env"), "SECRET_OF_ANOTHER_PROJECT=not-for-this-app\n");
  await writeFile(path.join(userData, ".env"), "SECRET_OF_THIS_APP=for-this-app\n");
  await launch(startedFrom);

  const secrets = await page.evaluate(async () => (await fetch("/api/secrets")).text());

  expect(secrets).toContain("SECRET_OF_THIS_APP");
  expect(secrets).not.toContain("SECRET_OF_ANOTHER_PROJECT");
});

test("reads an SQLite file", async () => {
  const files = path.join(userData, "data", "files");

  await mkdir(files, { recursive: true });
  execFileSync(process.execPath, ["-e", CREATE_SAMPLE, path.join(files, "sample.db")]);
  expect(await runDatabaseNode(page, "sample.db")).toContain("apple+pear");
});

test("the server refuses requests that don't come from the window", async () => {
  const url = new URL(page.url()).origin;

  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  // A request without the window's session cookie, as another program on this machine would send.
  const response = await fetch(`${url}/api/workflows`, { redirect: "manual" });

  expect([302, 303, 401]).toContain(response.status);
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
      .items.find((item) => item.label === "File")!
      .submenu!.items.find((item) => item.label === "Settings…")!
      .click(),
  );
  await expect(page.getByRole("heading", { name: "MCP servers" })).toBeVisible();

  // The window is signed in with the launch password, so changes are allowed.
  await expect(page.getByRole("button", { name: "Add a server" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the editor" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Not saved yet");
});

test("lets MCP clients in with a token made in the settings, also after a restart", async () => {
  const mcp = (token: string) =>
    fetch(new URL("/mcp", page.url()), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "ping",
      }),
    });

  await page
    .getByRole("button", {
      name: "Settings",
      exact: true,
    })
    .click();

  const access = page.getByRole("region", { name: "Running workflows from MCP clients" });

  expect((await mcp("anything")).status).toBe(404);
  await access.getByRole("button", { name: "Make a token" }).click();

  const token = (await access.getByRole("status").locator("code").textContent()) ?? "";

  expect(token).toMatch(/^[0-9a-f]{64}$/);
  expect((await mcp(token)).status).toBe(200);
  expect((await mcp("anything")).status).toBe(401);

  await closeWindow();
  await launch();
  expect((await mcp(token)).status).toBe(200);
});

test("closes a window with unsaved changes", async () => {
  await page.locator(".wf-name").fill("Not saved");
  await closeWindow();
});

test("reopens at the same address and offers the unsaved draft", async () => {
  const address = new URL(page.url()).origin;

  await page.locator(".wf-name").fill("Draft in the desktop app");
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("awa:draft:")).length))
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

test("serves its workflows to an MCP client over stdio with --mcp-stdio, next to the open window", async () => {
  // The workflow the window saves is offered to MCP clients.
  await page.locator(".wf-name").fill("Desktop stdio");
  await page
    .getByRole("button", {
      name: "MCP",
      exact: true,
    })
    .click();
  await page.getByLabel("Offer to MCP clients").click();
  await page.keyboard.press("Control+s");
  await expect.poll(async () => readdir(path.join(userData, "data", "workflows")).catch(() => [])).toHaveLength(1);

  const electronPath = createRequire(import.meta.url)("electron") as string;
  const client = new Client({
    name: "desktop-test",
    version: "1.0.0",
  });

  await client.connect(
    new StdioClientTransport({
      command: electronPath,
      args: [process.cwd(), "--mcp-stdio"],
      cwd: userData,
      env: {
        ...(process.env as Record<string, string>),
        MOCK_CLAUDE: "1",
        AWA_USER_DATA: userData,
        ANTHROPIC_API_KEY: "",
      },
      stderr: "ignore",
    }),
  );

  try {
    const { tools } = await client.listTools();

    // Next to the tools for building workflows, which are always there.
    expect(tools.map((tool) => tool.name)).toContain("desktop_stdio");
    const result = await client.callTool({
      name: "desktop_stdio",
      arguments: { input: "hi" },
    });

    expect(result.isError).toBe(false);
    expect((result.content as { text: string }[])[0].text).toContain("[mock");
  } finally {
    await client.close();
  }

  // The window's app is still running.
  await expect(page.locator(".wf-node")).toHaveCount(3);
});
