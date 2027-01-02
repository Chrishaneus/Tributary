import { openPreset } from "./sidebar";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("an MCP tool node lists the server's tools and calls one in a run", async ({ page }) => {
  const inspector = page.locator(".inspector");
  const choose = async (
    label: string,
    option: string,
  ) => {
    await inspector.getByLabel(label, { exact: true }).click();
    await page
      .getByRole("option", {
        name: option,
        exact: true,
      })
      .click();
  };

  // Manual trigger → MCP tool → Output.
  for (const name of ["Claude", "Output"]) {
    await page.locator(".wf-node", { hasText: name }).click();
    await page.keyboard.press("Delete");
  }

  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "MCP tool" }).click();
  await expect(inspector.locator(".issues li.error")).toHaveText(["Pick an MCP server."]);

  await choose("Server", "test (local)");
  await choose("Tool", "echo");
  await expect(inspector.locator(".mcp-tool-description")).toHaveText("Repeats the text it's given.");
  await expect(inspector.locator(".mcp-params li")).toHaveText([/text\s+string, required: Text to repeat/]);
  await inspector.getByRole("button", { name: "Fill in from the tool" }).click();
  await expect(inspector.getByLabel("Arguments (JSON)")).toHaveValue('{\n  "text": "{{input}}"\n}');
  await expect(inspector.locator(".issues li")).toHaveCount(0);

  await page.locator(".palette-item", { hasText: "Output" }).click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.locator(".run-panel textarea").nth(1).fill("hello");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".result pre")).toHaveText("echo: hello");

  // The call shows in the log, and opens to its arguments and result.
  const entry = page.locator(".log li", { hasText: "MCP tool: test › echo returned" });

  await entry.locator("summary").click();
  await expect(entry.locator("pre")).toHaveText('Arguments:\n{\n  "text": "hello"\n}\n\nResult:\necho: hello');
  await page.locator(".wf-node", { hasText: "MCP tool" }).click();
  await inspector.getByText("Tool calls (1)").click();
  await expect(inspector.locator(".tool-calls summary")).toHaveText(/test › echo/);

  // History keeps it.
  await page.locator(".wf-name").fill("MCP history test");
  const saved = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.url().includes("/api/workflows/"),
  );

  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();

  const { id } = (await (await saved).json()) as { id: string };
  try {
    await page
      .getByRole("button", {
        name: "▶ Run",
        exact: true,
      })
      .click();
    await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
    await page
      .getByRole("button", {
        name: "History",
        exact: true,
      })
      .click();
    await page.locator(".runs li .run-link").first().click();
    await expect(page.locator(".log li").first()).toContainText("Showing a past run");
    await expect(page.locator(".log li", { hasText: "MCP tool: test › echo returned" })).toHaveCount(1);
  } finally {
    await page.evaluate(async (id) => fetch(`/api/workflows/${id}`, { method: "DELETE" }), id);
  }
});

test("an MCP tool node reads resources and gets prompts", async ({ page }) => {
  const inspector = page.locator(".inspector");
  const choose = async (
    label: string,
    option: string,
  ) => {
    await inspector.getByLabel(label, { exact: true }).click();
    await page
      .getByRole("option", {
        name: option,
        exact: true,
      })
      .click();
  };

  const run = async (input: string) => {
    await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
    await page.locator(".run-panel textarea").nth(1).fill(input);
    await page
      .getByRole("button", {
        name: "▶ Run",
        exact: true,
      })
      .click();
    await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  };

  for (const name of ["Claude", "Output"]) {
    await page.locator(".wf-node", { hasText: name }).click();
    await page.keyboard.press("Delete");
  }

  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "MCP tool" }).click();
  await choose("Server", "test (local)");
  await choose("Action", "Read a resource");
  await inspector.getByLabel("Resource", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["A note", "greeting (template)"]);
  await page.getByRole("option", { name: "greeting (template)" }).click();
  await expect(inspector.getByLabel("Resource URI")).toHaveValue("test://greeting/{name}");
  await inspector.getByLabel("Resource URI").fill("test://greeting/{{input}}");
  await expect(inspector.locator(".issues li")).toHaveCount(0);
  await page.locator(".palette-item", { hasText: "Output" }).click();
  await run("Ada");
  await expect(page.locator(".result pre")).toHaveText("Hello, Ada!");

  await page.locator(".wf-node", { hasText: "MCP tool" }).click();
  await choose("Action", "Get a prompt");
  await choose("Prompt", "review");
  await expect(inspector.locator(".mcp-params li")).toHaveText([/text\s+string, required: What to review/]);
  await inspector.getByRole("button", { name: "Fill in from the prompt" }).click();
  await run("my essay");
  await expect(page.locator(".result pre")).toHaveText("Please review this:\n\nmy essay");
});

test("offers the servers from the MCP servers file", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "MCP tool" }).click();
  await page.locator(".inspector").getByLabel("Server", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["test (local)"]);
  await page.keyboard.press("Escape");
});

test("an Agent node can use an MCP server's tools", async ({ page }) => {
  for (const name of ["Claude", "Output"]) {
    await page.locator(".wf-node", { hasText: name }).click();
    await page.keyboard.press("Delete");
  }

  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page.locator(".palette-item", { hasText: "Agent" }).click();

  const ask = page.locator(".inspector").getByLabel('Ask a person before each call to "test"');

  await expect(ask).toHaveCount(0);
  await page.locator(".inspector").getByLabel('Tools of the MCP server "test"').click();

  // Each ticked server can be set to wait for approval before each call.
  await ask.click();
  await expect(ask).toBeChecked();
  await page.locator(".inspector").getByLabel('Tools of the MCP server "test"').click();
  await expect(ask).toHaveCount(0);
  await page.locator(".inspector").getByLabel('Tools of the MCP server "test"').click();
  await expect(ask).not.toBeChecked();
  await page.locator(".inspector").getByLabel("HTTP requests (under this app's network rules)").click();
  await page.locator(".palette-item", { hasText: "Output" }).click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.locator(".run-panel textarea").nth(1).fill("say hi");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();

  // Claude is mocked in these tests: the mock agent lists the tools it was given.
  await expect(page.locator(".log")).toContainText(
    "mock agent: would use test__echo, test__add, test__fail, test__env, test__read_resource",
  );
});

test("offers a saved workflow to MCP clients, which can run it", async ({ page, baseURL }) => {
  await openPreset(page, "Summarize text");
  await page
    .getByRole("button", {
      name: "MCP",
      exact: true,
    })
    .click();
  await page.getByLabel("Offer to MCP clients").click();
  await expect(page.locator(".mcp-serve")).toContainText("as the tool summarize_text");
  await expect(page.locator(".mcp-serve pre")).toHaveText(
    `claude mcp add --transport http tributary ${baseURL}/mcp --header "Authorization: Bearer $MCP_TOKEN"`,
  );
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".dirty")).toHaveCount(0);

  try {
    // The official MCP client, as Claude Code would connect.
    const client = new Client({
      name: "e2e",
      version: "1.0.0",
    });

    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), {
        requestInit: { headers: { Authorization: "Bearer e2e-mcp-token" } },
      }),
    );

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(["get_workflow_format", "create_workflow", "summarize_text"]);

    const result = await client.callTool({
      name: "summarize_text",
      arguments: { input: "a long text" },
    });

    expect(result.isError).toBe(false);
    expect((result.content as { text: string }[])[0].text).toContain("[mock claude-opus-5-5]");

    // The workflow is a resource too, with the run that just finished, and a prompt.
    const { resources } = await client.listResources();

    expect(resources.map((resource) => resource.uri)).toEqual(["tributary://workflows/summarize_text"]);

    const read = await client.readResource({ uri: "tributary://workflows/summarize_text" });
    const text = (read.contents[0] as { text: string }).text;

    expect(text).toMatch(/^# Summarize text/);
    expect(text).toMatch(/Finished at .* \(started from mcp\)\.\n\nInput:\n\na long text/);

    const { prompts } = await client.listPrompts();

    expect(prompts.map((prompt) => prompt.name)).toEqual(["summarize_text"]);

    const prompt = await client.getPrompt({
      name: "summarize_text",
      arguments: { input: "notes" },
    });

    expect((prompt.messages[0].content as { text: string }).text).toContain("with the tool `summarize_text`");
    await client.close();

    // Without the token, nothing.
    const refused = await fetch(`${baseURL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer wrong" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      }),
    });

    expect(refused.status).toBe(401);

    // The run is in History.
    await page
      .getByRole("button", {
        name: "History",
        exact: true,
      })
      .click();
    await expect(page.locator(".history li").first()).toContainText("mcp");
  } finally {
    // Deleting needs a same-site request.
    const saved = await page.evaluate(() => fetch("/api/workflows").then((response) => response.json()));
    for (const workflow of saved as { id: string }[]) {
      await page.evaluate((workflowId) => fetch(`/api/workflows/${workflowId}`, { method: "DELETE" }), workflow.id);
    }
  }
});
