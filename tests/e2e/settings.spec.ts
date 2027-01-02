import { MCP_FILE, PASSWORD_PORT } from "../../playwright.config";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";
import { execFileSync } from "node:child_process";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const servers = (page: Page) => page.locator(".mcp-servers > li");
const server = (
  page: Page,
  name: string,
) => servers(page).filter({ has: page.locator(".mcp-server-title").getByText(name, { exact: true }) });
const fileServers = async () => JSON.parse(await readFile(MCP_FILE, "utf8")).mcpServers;

test("Delete pressed in the settings leaves the selected node on the canvas", async ({ page }) => {
  await page.goto("/");
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Add a server" }).focus();
  await page.keyboard.press("Delete");
  await page.goBack();
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("MCP servers can be added, tested, changed and removed in the settings", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);

  // An unsaved change, which opening the settings mustn't lose.
  await page.getByLabel("Workflow name").fill("Kept while in settings");

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "MCP servers" })).toBeVisible();
  await expect(servers(page)).toHaveCount(1);
  await expect(server(page, "test")).toContainText("node tests/fixtures/mcp-test-server.mjs");
  await expect(page.getByText("On: MCP clients with MCP_TOKEN")).toBeVisible();

  await page.getByRole("button", { name: "Test test" }).click();
  await expect(server(page, "test").getByRole("status")).toHaveText("Connected: 4 tools (echo, add, fail, env).");

  // Add a local server with a key in its environment.
  await page.getByRole("button", { name: "Add a server" }).click();
  const form = page.getByRole("form", { name: "New MCP server" });

  await form.getByLabel("Name", { exact: true }).fill("second");
  await form.getByLabel("Command").fill("node");
  await form.getByLabel("Arguments, one per line").fill("tests/fixtures/mcp-test-server.mjs");
  await form.getByLabel("Environment variables, NAME=value per line").fill("API_TOKEN=abc123\nDEBUG=1");

  // Tested before it's saved.
  await form.getByRole("button", { name: "Test" }).click();
  await expect(form.getByRole("status")).toHaveText("Connected: 4 tools (echo, add, fail, env).");
  await form.getByRole("button", { name: "Add server" }).click();
  await expect(form).toHaveCount(0);
  await expect(servers(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Test second" }).click();
  await expect(server(page, "second").getByRole("status")).toHaveText(/^Connected: 4 tools/);

  // The key isn't shown, and it's kept when the server is renamed.
  await page.getByRole("button", { name: "Edit second" }).click();
  const edit = page.getByRole("form", { name: "MCP server second" });

  await expect(edit.getByLabel("Environment variables, NAME=value per line")).toHaveValue(
    "API_TOKEN=••••••••\nDEBUG=1",
  );

  // A test of the changed settings uses the hidden value that's saved.
  await edit.getByRole("button", { name: "Test" }).click();
  await expect(edit.getByRole("status")).toHaveText(/^Connected/);
  await edit.getByLabel("Name", { exact: true }).fill("renamed");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(server(page, "renamed")).toBeVisible();
  expect((await fileServers()).renamed.env).toEqual({
    API_TOKEN: "abc123",
    DEBUG: "1",
  });

  // Mistakes are explained, and nothing is saved.
  await page.getByRole("button", { name: "Add a server" }).click();
  const bad = page.getByRole("form", { name: "New MCP server" });

  await bad.getByLabel("Name", { exact: true }).fill("renamed");
  await bad.getByLabel("Command").fill("node");
  await bad.getByRole("button", { name: "Add server" }).click();
  await expect(bad.getByRole("alert")).toHaveText('There\'s already a server called "renamed".');
  await bad.getByRole("button", { name: "Cancel" }).click();

  // Back in the editor, the workflow is as it was and the new server can be picked.
  await page.getByRole("button", { name: "Back to the editor" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByLabel("Workflow name")).toHaveValue("Kept while in settings");
  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "MCP tool" }).click();
  await page.locator(".inspector").getByLabel("Server", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["test (local)", "renamed (local)"]);
  await page.keyboard.press("Escape");

  // Remove it again; the node's list follows.
  await page.getByRole("button", { name: "Settings" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove renamed" }).click();
  await expect(servers(page)).toHaveCount(1);
  expect(Object.keys(await fileServers())).toEqual(["test"]);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "MCP servers" })).toHaveCount(0);

  // (Escape above also cleared the selection.)
  await page.locator(".wf-node", { hasText: "MCP tool" }).click();
  await page.locator(".inspector").getByLabel("Server", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["test (local)"]);
  await page.keyboard.press("Escape");
});

test("a remote server's headers are hidden, and /settings works on its own", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Add a server" }).click();

  const form = page.getByRole("form", { name: "New MCP server" });

  await form.getByLabel("Name", { exact: true }).fill("remote");
  await form.getByLabel("Kind").click();
  await page.getByRole("option", { name: "Remote: an address" }).click();
  await form.getByLabel("Address").fill("https://mcp.example.invalid/mcp");
  await form.getByLabel("Headers, Name: value per line").fill("Authorization: Bearer abc\nX-Team: {{secret.TEAM}}");
  await form.getByRole("button", { name: "Add server" }).click();
  await expect(server(page, "remote")).toContainText("https://mcp.example.invalid/mcp");

  await page.getByRole("button", { name: "Edit remote" }).click();
  await expect(page.getByLabel("Headers, Name: value per line")).toHaveValue(
    "Authorization: ••••••••\nX-Team: {{secret.TEAM}}",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await fileServers()).remote).toEqual({
    type: "http",
    url: "https://mcp.example.invalid/mcp",
    headers: { Authorization: "Bearer abc", "X-Team": "{{secret.TEAM}}" },
  });

  // The settings API never sends the hidden value.
  const listed = await (await page.request.get("/api/mcp-servers")).text();

  expect(listed).not.toContain("Bearer abc");

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove remote" }).click();
  await expect(servers(page)).toHaveCount(1);

  await page.getByRole("link", { name: "Back to the editor" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("servers can't be changed from an address that isn't this machine's", async ({ request }) => {
  const response = await request.post("/api/mcp-servers", {
    headers: { Host: "rebound.example:4173", "Content-Type": "application/json" },
    data: { name: "evil", type: "stdio", command: "touch", args: ["/tmp/pwned"], env: {} },
  });

  expect(response.status()).toBe(403);

  // Testing settings runs their command too, so the same goes for that.
  const tested = await request.post("/api/mcp-test", {
    headers: { Host: "rebound.example:4173", "Content-Type": "application/json" },
    data: { server: { name: "evil", type: "stdio", command: "touch", args: ["/tmp/pwned"], env: {} } },
  });

  expect(tested.status()).toBe(403);
  expect(Object.keys(await fileServers())).toEqual(["test"]);
});

test("servers can be pasted as JSON", async ({ page }) => {
  await page.goto("/settings");
  const paste = async (text: string) => {
    await page.getByRole("button", { name: "Paste JSON" }).click();
    await page.getByRole("textbox", { name: "Server JSON" }).fill(text);
    await page.getByRole("button", { name: "Use it" }).click();
  };

  // Several servers, as in another app's file, are added at once.
  await paste(
    JSON.stringify({
      mcpServers: {
        one: { command: "node", args: ["tests/fixtures/mcp-test-server.mjs"] },
        two: { type: "http", url: "https://two.example.invalid/mcp" },
      },
    }),
  );

  await expect(servers(page)).toHaveCount(3);
  await expect(server(page, "two")).toContainText("https://two.example.invalid/mcp");

  // One server without a name opens in the form, to check and name first.
  await paste('{ "command": "npx", "args": ["-y", "some-server"], "env": { "DEBUG": "1" } }');
  const form = page.getByRole("form", { name: "New MCP server" });

  await expect(form.getByLabel("Command")).toHaveValue("npx");
  await expect(form.getByLabel("Arguments, one per line")).toHaveValue("-y\nsome-server");
  await form.getByLabel("Name", { exact: true }).fill("three");
  await form.getByRole("button", { name: "Add server" }).click();
  await expect(servers(page)).toHaveCount(4);

  // Names that are taken are reported.
  await paste('"one": { "command": "node" }');
  await expect(page.getByRole("form", { name: "New MCP server" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await paste(JSON.stringify({ mcpServers: { one: { command: "x" }, four: { command: "y" } } }));
  await expect(page.getByRole("alert")).toHaveText('Not added: one: There\'s already a server called "one".');
  await page.getByRole("button", { name: "Cancel" }).click();

  for (const name of ["one", "two", "three", "four"]) {
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(server(page, name)).toHaveCount(0);
  }

  expect(Object.keys(await fileServers())).toEqual(["test"]);
});

test("connected accounts list each network, and ask for what a network's app needs", async ({ page }) => {
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "Connected accounts" });

  await expect(section.getByText("Facebook and Instagram", { exact: true })).toBeVisible();
  await expect(section.getByText("X", { exact: true })).toBeVisible();

  // The test server has no apps set up, so nothing can be connected yet.
  await expect(section.getByRole("button", { name: "Connect an account on X" })).toBeDisabled();
  await expect(section.getByRole("button", { name: "Enter value: X app ID" })).toBeVisible();
  await expect(section.locator("code", { hasText: "/api/accounts/callback" })).toBeVisible();
});

test("says so when an account can't be disconnected", async ({ page }) => {
  await page.route("**/api/accounts", async (route) => {
    const { providers } = await (await route.fetch()).json();
    const ada = { key: "x:1", provider: "x", name: "Ada", refreshable: true };

    await route.fulfill({ json: { providers, accounts: [ada] } });
  });
  await page.route("**/api/accounts/*", (route) =>
    route.fulfill({
      status: 500,
      json: { message: "The disk is read-only." },
    }),
  );
  await page.goto("/settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Disconnect Ada" }).click();
  await expect(page.getByText("Couldn't disconnect Ada: The disk is read-only.")).toBeVisible();
});

test("the accounts' sign-in return works without the app's own sign-in, and refuses a made-up sign-in", async ({
  request,
}) => {
  const response = await request.get(`http://localhost:${PASSWORD_PORT}/api/accounts/callback?state=made-up&code=c`);

  expect(response.status()).toBe(400);
  expect(await response.text()).toContain("expired or was already used");
});

test.describe("providers", () => {
  // Saved providers are shared by every test on this server, so they're removed again.
  test.afterEach(async ({ request }) => {
    await request.put("/api/providers", { data: { default: "", providers: [] } });
  });

  test("a cloud provider's refusal fallback can be another model, or off", async ({ page }) => {
    await page.goto("/settings");
    const section = page.getByRole("region", { name: "Providers" });

    await section.getByRole("button", { name: "Add a provider" }).click();

    const form = section.getByRole("form", { name: "Provider settings" });

    await form.getByLabel("Kind").click();
    await page.getByRole("option", { name: "Claude on Amazon Bedrock" }).click();
    await form.getByLabel("Name", { exact: true }).fill("aws");
    await expect(form.getByLabel("When Claude declines a request")).toHaveText(
      "Send it to claude-opus-4-8 (the default)",
    );
    await form.getByLabel("When Claude declines a request").click();
    await page.getByRole("option", { name: "Send it to another model" }).click();
    await form.getByLabel("Fallback model").fill("claude-sonnet-5-5");
    await form.getByRole("button", { name: "Save" }).click();

    const row = section.locator(".provider-list > li").last();

    await expect(row).toContainText("declined requests go to claude-sonnet-5-5");

    await row.getByRole("button", { name: "Edit aws" }).click();
    await form.getByLabel("When Claude declines a request").click();
    await page.getByRole("option", { name: "Don't send it again" }).click();
    await expect(form.getByLabel("Fallback model")).toHaveCount(0);
    await form.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("no refusal fallback");
  });

  test("a provider can be added, tested, used by a Claude node, and removed", async ({ page }) => {
    await page.goto("/settings");
    const section = page.getByRole("region", { name: "Providers" });

    await expect(section.locator(".provider-list > li .mcp-server-title")).toHaveText([
      "Claude API",
      "Claude Code login",
    ]);

    await section.getByRole("button", { name: "Add a provider" }).click();
    const form = section.getByRole("form", { name: "Provider settings" });

    await form.getByLabel("Name", { exact: true }).fill("ollama");
    await form.getByLabel("Shown as (optional)").fill("Ollama");
    await form.getByLabel("Address").fill("http://localhost:11434/v1");
    await form.getByLabel("API key secret (optional)").fill("");
    await expect(form.locator(".issues li")).toHaveText(["Enter the model nodes use when they don't choose one."]);
    await form.getByLabel("Default model").fill("llama3.3");
    await form.getByRole("button", { name: "Test" }).click();
    await expect(form.getByRole("status")).toHaveText("Mock mode: nothing was sent.");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toHaveCount(0);
    await expect(section.locator(".provider-list > li").last()).toContainText(
      "ollama · OpenAI-compatible API · http://localhost:11434/v1 · default model llama3.3",
    );

    // A Claude node on the new provider offers its models, and hides Claude's own settings.
    await page.goto("/");
    await page.locator(".wf-node", { hasText: "Claude" }).first().click();

    const inspector = page.locator(".inspector");

    await expect(inspector.getByLabel("Effort")).toBeVisible();
    await inspector.getByLabel("Provider").click();
    await page.getByRole("option", { name: "Ollama" }).click();
    await expect(inspector.getByLabel("Model", { exact: true })).toHaveText("Provider default (llama3.3)");
    await expect(inspector.getByLabel("Effort")).toHaveCount(0);
    await expect(inspector.getByText("Web search")).toHaveCount(0);
    await expect(page.locator(".wf-node", { hasText: "Ollama · llama3.3 (default)" })).toBeVisible();

    await page.goto("/settings");
    page.once("dialog", (dialog) => dialog.accept());
    await section.getByRole("button", { name: "Remove Ollama" }).click();
    await expect(section.locator(".provider-list > li")).toHaveCount(2);
  });

  test("an OpenAI model offers the efforts it takes, and hides the setting when it takes none", async ({ page }) => {
    await page.goto("/settings");
    const section = page.getByRole("region", { name: "Providers" });

    await section.getByRole("button", { name: "Add a provider" }).click();
    const form = section.getByRole("form", { name: "Provider settings" });

    await form.getByLabel("Name", { exact: true }).fill("openai");
    await form.getByLabel("Shown as (optional)").fill("OpenAI");
    await form.getByLabel("Address").fill("https://api.openai.com/v1");
    await form.getByLabel("API key secret (optional)").fill("");
    await form.getByLabel("Default model").fill("gpt-5.5-pro");
    await form
      .getByLabel(/models/i)
      .last()
      .fill("gpt-4.1");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toHaveCount(0);

    await page.goto("/");
    await page.locator(".wf-node", { hasText: "Claude" }).first().click();

    const inspector = page.locator(".inspector");

    await inspector.getByLabel("Provider").click();
    await page.getByRole("option", { name: "OpenAI" }).click();
    await inspector.getByLabel("Effort").click();
    await expect(page.getByRole("option")).toHaveText(["medium", "high", "xhigh"]);
    await page.getByRole("option", { name: "xhigh" }).click();
    await expect(inspector.getByText("Show a summary of the model's thinking")).toBeVisible();

    await inspector.getByLabel("Model", { exact: true }).click();
    await page.getByRole("option", { name: "gpt-4.1" }).click();
    await expect(inspector.getByLabel("Effort")).toHaveCount(0);
    await expect(inspector.getByText("Show a summary of the model's thinking")).toHaveCount(0);

    await page.goto("/settings");
    page.once("dialog", (dialog) => dialog.accept());
    await section.getByRole("button", { name: "Remove OpenAI" }).click();
    await expect(section.locator(".provider-list > li")).toHaveCount(2);
  });
});

test("a repository can be added with the commands found in it, used by a node, and removed", async ({ page }) => {
  const folder = await mkdtemp(path.join(tmpdir(), "tributary-repository-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", folder, ...args], { stdio: "ignore" });

  await writeFile(path.join(folder, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  await writeFile(path.join(folder, "package-lock.json"), "{}");
  git("init", "--initial-branch=main");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--no-gpg-sign", "-m", "First");
  git("remote", "add", "origin", folder);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Add a repository" }).click();
  const form = page.getByRole("form", { name: "Repository settings" });

  await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
  await form.getByLabel("Name", { exact: true }).fill("shop");
  await form.getByLabel("Folder on this machine (optional)").fill(folder);
  await form.getByRole("button", { name: "Check" }).click();
  await expect(form.getByRole("status")).toHaveText("The remote answers. Its default branch is main.");
  await form.getByRole("button", { name: "Use these commands" }).click();
  await expect(form.getByLabel("Setup commands, one per line (optional)")).toHaveValue("npm ci");
  await expect(form.getByLabel("Update commands, one per line (optional)")).toHaveValue("npm install --ignore-scripts");
  await form.getByLabel("Test commands, one per line").fill("npm test | tee log");
  await expect(form.getByText(/shell syntax/)).toBeVisible();
  await form.getByLabel("Test commands, one per line").fill("npm test");
  await expect(form.getByLabel("Network while testing")).toHaveCount(0);
  await form.getByLabel("Container image (optional)").fill("--privileged");
  await expect(form.getByText("The container image must be a name such as node:24.")).toBeVisible();
  await form.getByLabel("Container image (optional)").fill("node:24");
  await expect(form.getByLabel("Network while testing")).toHaveText("None");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator(".repositories > li")).toContainText("Tests: npm test · in a container of node:24");

  // A node offers it by name.
  await page.goto("/");
  await page.getByRole("button", { name: "Local repository" }).click();
  await expect(page.getByText("Set up: shop.")).toBeVisible();

  await page.goto("/settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove shop" }).click();
  await expect(page.locator(".repositories > li")).toHaveCount(0);
  await rm(folder, { recursive: true });
});

test("a secret is entered where it's used, replaced and deleted in the settings, and never shown", async ({ page }) => {
  const answers: string[] = [];

  page.on("response", async (response) => {
    if (response.url().includes("/api/secrets")) {
      answers.push(await response.text().catch(() => ""));
    }
  });

  // In a node's settings.
  await page.goto("/");
  await page.getByRole("button", { name: "Slack" }).first().click();
  const inspector = page.locator(".inspector");

  await inspector.getByLabel("Webhook URL secret").fill("E2E_HOOK");
  await expect(inspector.getByText("Not set yet.")).toBeVisible();
  await inspector.getByRole("button", { name: "Enter value: SECRET_E2E_HOOK" }).click();
  await inspector.getByLabel("Value of SECRET_E2E_HOOK").fill("https://hooks.example/first-value");
  await page.keyboard.press("Enter");
  await expect(inspector.getByText("Saved in the app.")).toBeVisible();

  // For a network's app, which can then be connected.
  await page.goto("/settings");
  const network = page.locator(".account-providers > li", { hasText: "Reddit" });

  await expect(network.getByRole("button", { name: "Connect an account on Reddit" })).toBeDisabled();
  for (const part of ["Reddit app ID", "Reddit app secret"]) {
    await network.getByRole("button", { name: `Enter value: ${part}` }).click();
    await network.getByLabel(`Value of ${part}`).fill("first-value");
    await network.getByRole("button", { name: "Save" }).click();
  }

  await expect(network.getByRole("button", { name: "Connect an account on Reddit" })).toBeEnabled();

  // In the list of all of them.
  const section = page.locator("section", {
    has: page.getByRole("heading", {
      name: "Secrets",
      exact: true,
    }),
  });
  const rows = section.locator(".secret-list > li");

  // Also the server's own token for MCP clients.
  await expect(rows).toHaveCount(4);
  await section.getByRole("button", { name: "Add a secret" }).click();
  await section.getByLabel("Name").fill("SECRET_E2E_HOOK");
  await expect(section.getByText("E2E_HOOK is set already")).toBeVisible();
  await section.getByLabel("Name").fill("E2E_OTHER");
  await section.getByLabel("Value", { exact: true }).fill("first-value");
  await section.getByRole("button", { name: "Save" }).click();
  await expect(rows).toHaveCount(5);

  await section.getByRole("button", { name: "Replace SECRET_E2E_OTHER" }).click();
  await section.getByLabel("Value of SECRET_E2E_OTHER").fill("second-value");
  await section.getByRole("button", { name: "Save" }).click();
  await expect(section.getByLabel("Value of SECRET_E2E_OTHER")).toHaveCount(0);

  page.on("dialog", (dialog) => dialog.accept());
  for (const name of ["E2E_HOOK", "E2E_OTHER", "REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"]) {
    await section
      .getByRole("button", {
        name: `Delete ${name}`,
        exact: true,
      })
      .click();
    await expect(rows.filter({ hasText: name })).toHaveCount(0);
  }

  await expect(rows).toHaveCount(1);
  await expect(network.getByRole("button", { name: "Connect an account on Reddit" })).toBeDisabled();
  expect(answers.length).toBeGreaterThan(6);
  expect(answers.join()).not.toContain("-value");
});

test("the settings can be searched, and lead to each group from the left", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await page.getByRole("button", { name: "Settings" }).click();

  const search = page.getByRole("searchbox", { name: "Search settings" });
  const groups = page.getByRole("navigation", { name: "Settings groups" });
  const heading = (name: string) =>
    page.getByRole("heading", {
      name,
      exact: true,
    });

  // Ready to type in. Only the entries that match are left, and the groups they're in.
  await expect(search).toBeFocused();
  await page.keyboard.type("reddit");
  await expect(page.locator(".account-providers > li").filter({ visible: true })).toHaveCount(1);
  await expect(groups.getByRole("link")).toHaveText(["Connected accounts"]);
  await expect(heading("Providers")).toBeHidden();

  await search.fill("no such thing");
  await expect(page.getByRole("status").filter({ hasText: 'No settings match "no such thing".' })).toBeVisible();

  // A form that's open stays, with what was typed in it.
  await search.fill("");
  await page.getByRole("button", { name: "Add a repository" }).click();
  await page.getByRole("form", { name: "Repository settings" }).getByLabel("Name", { exact: true }).fill("half-typed");
  await search.fill("ollama");
  await expect(heading("Providers")).toBeVisible();
  await expect(heading("Secrets")).toBeHidden();
  await expect(page.getByRole("form", { name: "Repository settings" }).getByLabel("Name", { exact: true })).toHaveValue(
    "half-typed",
  );

  // Escape clears the search, and doesn't close the settings.
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(groups.getByRole("link")).toHaveCount(8);

  // The groups lead to their section without closing the settings, and follow along when scrolling.
  await groups.getByRole("link", { name: "Connected accounts" }).click();
  await expect(heading("Connected accounts")).toBeInViewport();
  await expect(groups.locator("[aria-current]")).toHaveText("Connected accounts");
  await groups.getByRole("link", { name: "Secrets" }).click();
  await expect(heading("Secrets")).toBeInViewport();
  await expect(groups.locator("[aria-current]")).toHaveText("Secrets");
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, -20_000);
  await expect(groups.locator("[aria-current]")).toHaveText("Providers");
  await page.getByRole("button", { name: "Back to the editor" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(3);

  // An address can lead straight to a section.
  await page.goto("/settings#secrets");
  await expect(heading("Secrets")).toBeInViewport();
  await expect(groups.locator("[aria-current]")).toHaveText("Secrets");
});

test("web access and Git servers are changed in the settings", async ({ page }) => {
  await page.goto("/settings#network");
  const access = page.getByRole("form", { name: "Web access" });
  const servers = page.getByRole("form", { name: "Git servers" });
  const save = (form: typeof access) => form.getByRole("button", { name: "Save" }).click();

  try {
    await access.getByLabel("Allowed hosts, one per line").fill("https://example.com/");
    await save(access);
    await expect(access.getByRole("alert")).toContainText("isn't a host");
    await access.getByLabel("Allowed hosts, one per line").fill("localhost\nexample.com");
    await save(access);
    await expect(access.getByRole("status")).toHaveText("Saved.");

    await servers.getByLabel("Servers, one per line").fill("git.example.com gitlab\nphab.example.com phabricator");
    await save(servers);
    await expect(servers.getByRole("status")).toHaveText("Saved.");

    await page.reload();
    await expect(access.getByLabel("Allowed hosts, one per line")).toHaveValue("localhost\nexample.com");
    await expect(servers.getByLabel("Servers, one per line")).toHaveValue(
      "git.example.com gitlab\nphab.example.com phabricator",
    );
  } finally {
    await page.request.put("/api/settings", { data: { HTTP_ALLOWED_HOSTS: "", GIT_SERVERS: "" } });
  }
});
