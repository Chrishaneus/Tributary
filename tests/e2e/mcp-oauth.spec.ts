import { MCP_FILE, PORT } from "../../playwright.config";
import { expect, test } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";

let server: ChildProcess;
let port: number;

/** A free port on this machine. */
const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

test.beforeAll(async () => {
  port = await freePort();

  // The redirect URL the app registered by hand allows.
  const callback = `http://localhost:${PORT}/api/mcp-oauth/callback`;

  server = spawn(process.execPath, ["tests/fixtures/mcp-oauth-server.mjs", String(port), callback], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve) => server.stdout!.once("data", () => resolve()));
});

test.afterAll(() => {
  server.kill();
});

test("signs in to a remote MCP server with OAuth, uses it, and signs out", async ({ page }) => {
  const url = `http://127.0.0.1:${port}/mcp`;
  const added = await page.request.post("/api/mcp-servers", {
    data: { name: "secure", type: "http", url, headers: {} },
  });

  expect(added.status()).toBe(201);

  try {
    // Without a sign-in, the server refuses, and the error says what to do.
    const refused = await page.request.post("/api/mcp-servers/secure/test", {
      headers: { "Content-Type": "application/json" },
    });

    expect(refused.status()).toBe(502);
    expect((await refused.json()).message).toContain("use Sign in under Settings → MCP servers");

    await page.goto("/settings");
    const row = page.locator(".mcp-servers > li", { hasText: "secure" });
    const popup = page.waitForEvent("popup");

    await row.getByRole("button", { name: "Sign in to secure" }).click();

    // The server's sign-in page approves at once and sends the browser back to the app.
    const signInPage = await popup;

    await expect(signInPage.getByRole("heading")).toHaveText("Signed in");
    await expect(signInPage.locator("p")).toHaveText(
      'Tributary is signed in to the MCP server "secure". You can close this page.',
    );
    await signInPage.close();
    await expect(row.locator(".badge.signed-in")).toHaveText("signed in");
    await expect(row.getByRole("status")).toHaveText("Signed in.");

    await row.getByRole("button", { name: "Test secure" }).click();
    await expect(row.getByRole("status")).toHaveText("Connected: 1 tool (whoami).");

    // The tokens stay on the server: in a file only its owner can read, never sent to the page.
    const signIns = JSON.parse(await readFile(path.join(path.dirname(MCP_FILE), "mcp-oauth.json"), "utf8"));
    const token = signIns.secure.tokens.access_token as string;

    expect(token).toBeTruthy();
    expect(await (await page.request.get("/api/mcp-servers")).text()).not.toContain(token);

    // A callback with a state no sign-in started is refused.
    const forged = await page.request.get("/api/mcp-oauth/callback?state=made-up&code=x");

    expect(forged.status()).toBe(400);
    expect(await forged.text()).toContain("This sign-in isn&#39;t known");

    await row.getByRole("button", { name: "Sign out of secure" }).click();
    await expect(row.locator(".badge.signed-in")).toHaveCount(0);
    await row.getByRole("button", { name: "Test secure" }).click();
    await expect(row.getByRole("status")).toContainText("Sign in under Settings");
  } finally {
    // Changes need a same-site request.
    await page.goto("/settings");
    await page.evaluate(() => fetch("/api/mcp-servers/secure", { method: "DELETE" }));
    expect(Object.keys(JSON.parse(await readFile(MCP_FILE, "utf8")).mcpServers)).toEqual(["test"]);
  }
});

test("signs in with an OAuth app registered by hand, entered in the server's form", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Add a server" }).click();

  const form = page.getByRole("form", { name: "New MCP server" });

  await form.getByLabel("Name", { exact: true }).fill("handmade");
  await form.getByLabel("Kind").click();
  await page.getByRole("option", { name: "Remote: an address" }).click();
  await form.getByLabel("Address").fill(`http://127.0.0.1:${port}/mcp`);

  // The form says which redirect URL to register.
  await expect(form.locator(".mcp-oauth-app")).toContainText(`${new URL(page.url()).origin}/api/mcp-oauth/callback`);
  await form.getByLabel("Client ID").fill("hand-made");
  await form.getByLabel("Client secret, if it has one").fill("hand-made-secret");
  await form.getByRole("button", { name: "Add server" }).click();

  try {
    // The secret is kept in the file but not shown again. The save finishes after the click returns.
    const saved = async () => JSON.parse(await readFile(MCP_FILE, "utf8")).mcpServers.handmade?.oauth;

    await expect.poll(saved).toEqual({
      clientId: "hand-made",
      clientSecret: "hand-made-secret",
    });

    const listed = await (await page.request.get("/api/mcp-servers")).text();

    expect(listed).not.toContain("hand-made-secret");

    const row = page.locator(".mcp-servers > li", { hasText: "handmade" });
    const popup = page.waitForEvent("popup");

    await row.getByRole("button", { name: "Sign in to handmade" }).click();

    const signInPage = await popup;

    await expect(signInPage.getByRole("heading")).toHaveText("Signed in");
    await signInPage.close();
    await expect(row.locator(".badge.signed-in")).toHaveText("signed in");

    // The sign-in went through only because the server's token endpoint took this app's ID and secret.
    await row.getByRole("button", { name: "Test handmade" }).click();
    await expect(row.getByRole("status")).toHaveText("Connected: 1 tool (whoami).");

    const signIns = JSON.parse(await readFile(path.join(path.dirname(MCP_FILE), "mcp-oauth.json"), "utf8"));

    expect(signIns.handmade.client).toMatchObject({ client_id: "hand-made" });
    expect(JSON.stringify(signIns)).not.toContain("hand-made-secret");
  } finally {
    await page.evaluate(() => fetch("/api/mcp-servers/handmade", { method: "DELETE" }));
    expect(Object.keys(JSON.parse(await readFile(MCP_FILE, "utf8")).mcpServers)).toEqual(["test"]);
  }
});
