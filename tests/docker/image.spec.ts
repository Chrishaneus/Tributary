// Smoke test of the Docker image, started by scripts/docker-smoke.js with Claude mocked and a
// password: sign in, run and save a workflow, serve MCP over stdio, then restart the container and find
// the workflow and its run again.
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";
import { CREATE_SAMPLE, runDatabaseNode } from "../database-run.ts";

const CONTAINER = process.env.DOCKER_SMOKE_CONTAINER!;
const PASSWORD = process.env.DOCKER_SMOKE_PASSWORD!;
const NAME = "Smoke test workflow";

test.describe.configure({ mode: "serial" });

async function signIn(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".wf-node")).not.toHaveCount(0);
}

async function showWorkflows(page: Page) {
  const tab = page.getByRole("tab", { name: /^Workflows/ });
  if ((await tab.getAttribute("aria-selected")) !== "true") {
    await tab.click();
  }
}

test("runs as a user without root rights, and refuses the API without signing in", async ({ request }) => {
  expect(execFileSync("docker", ["exec", CONTAINER, "id", "-u"], { encoding: "utf8" }).trim()).not.toBe("0");
  expect((await request.get("/api/workflows")).status()).toBe(401);
});

test("reports that it's healthy", async () => {
  const health = () =>
    execFileSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", CONTAINER], { encoding: "utf8" }).trim();
  await expect.poll(health, { timeout: 30_000 }).toBe("healthy");
});

test("signs in, runs a preset and saves it", async ({ page }) => {
  await signIn(page);
  await showWorkflows(page);
  await page.getByRole("button", { name: /Summarize text/ }).click();
  await page.locator(".wf-name").fill(NAME);
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);

  // Claude is mocked: its answer quotes the prompt.
  await expect(page.getByText(/\[mock claude-/).first()).toBeVisible();
  const saved = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.url().includes("/api/workflows/"),
  );

  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  expect((await saved).ok()).toBe(true);
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
});

test("reads an SQLite file", async ({ page }) => {
  const sample = "/app/data/files/sample.db";

  execFileSync("docker", ["exec", CONTAINER, "mkdir", "-p", "/app/data/files"]);
  execFileSync("docker", ["exec", CONTAINER, "node", "-e", CREATE_SAMPLE, sample]);
  await signIn(page);
  expect(await runDatabaseNode(page, "sample.db")).toContain("apple+pear");
});

test("serves MCP over stdio", async () => {
  const client = new Client({
    name: "docker-smoke",
    version: "1.0.0",
  });

  await client.connect(
    new StdioClientTransport({
      command: "docker",
      args: ["exec", "-i", CONTAINER, "node", "scripts/mcp-stdio.js"],
      stderr: "ignore",
    }),
  );

  try {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain("create_workflow");
  } finally {
    await client.close();
  }
});

test("keeps the workflow and its run after a restart", async ({ page }) => {
  execFileSync("docker", ["restart", CONTAINER]);
  await expect
    .poll(async () => (await fetch(`${test.info().project.use.baseURL}/login`).catch(() => null))?.status, {
      timeout: 60_000,
    })
    .toBe(200);

  await signIn(page);
  await showWorkflows(page);
  await page.locator(".list li .saved-name", { hasText: NAME }).click();
  await page
    .getByRole("button", {
      name: "History",
      exact: true,
    })
    .click();
  await expect(page.locator(".runs li")).toHaveCount(1);
  await page.locator(".runs li .run-link").click();
  await expect(page.locator(".log li").first()).toContainText("Showing a past run");
});
