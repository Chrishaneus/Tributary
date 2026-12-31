// Runs every preset end to end through /api/run, as the editor runs it, with Claude mocked. The
// schema test only checks presets are valid; this one catches a node change that quietly breaks one.
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Preset, RunEvent, Workflow } from "#lib/common/types.ts";
import { PRESETS } from "#lib/server/presets/index.ts";
import * as run from "../run/+server";

// Claude is mocked: it quotes the start of its prompt, or returns sample JSON matching the schema
// (the first value of each enum). The Web page digest preset fetches a page from 127.0.0.1.
vi.mock("$app/env/private", () => ({
  ANTHROPIC_API_KEY: undefined,
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  APP_PASSWORD: undefined,
  NO_SCHEDULES: true,
  MCP_TOKEN: undefined,
  HTTP_BLOCK_PRIVATE: false,
  HTTP_ALLOWED_HOSTS: [],
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

const PAGE =
  "<html><head><title>Rivers</title></head><body><nav>Menu</nav><p>Tributaries feed rivers.</p></body></html>";

let temporaryFolder: string;
let server: Server;
let pageUrl: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "presets-"));
  process.env.WORKFLOWS_DIR = path.join(temporaryFolder, "workflows");
  process.env.RUNS_DIR = path.join(temporaryFolder, "runs");
  server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(PAGE));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/rivers`;
});

afterAll(async () => {
  server.close();
  delete process.env.WORKFLOWS_DIR;
  delete process.env.RUNS_DIR;
  await rm(temporaryFolder, {
    recursive: true,
    force: true,
  });
});

async function runPreset(
  preset: Preset,
  input: string,
): Promise<RunEvent[]> {
  const { category: _category, ...workflow } = preset;
  const request = new Request("http://localhost:3000/api/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      workflow: workflow satisfies Workflow,
      input,
    }),
  });
  const response = await (run.POST as unknown as (event: unknown) => Promise<Response>)({ request });

  expect(response.status).toBe(200);

  const text = await response.text();

  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RunEvent);
}

/** The input the editor would start the preset with: its trigger's sample input. */
function sampleInput(preset: Preset): string {
  const trigger = preset.nodes.find((node) => node.data.kind === "trigger");
  return (trigger?.data.config as { sampleInput?: string } | undefined)?.sampleInput ?? "";
}

describe("every preset", () => {
  it("is covered here", () => {
    expect(PRESETS.length).toBeGreaterThan(0);
  });

  it.each(PRESETS.map((preset) => [preset.name, preset] as const))("%s runs to the end", async (_name, preset) => {
    const input = preset.id === "preset-web-summary" ? pageUrl : sampleInput(preset);
    const events = await runPreset(preset, input);

    const errors = events.filter((event) => event.type === "node-error");

    expect(errors, JSON.stringify(errors)).toEqual([]);

    const end = events.find((event) => event.type === "run-end") as Extract<RunEvent, { type: "run-end" }>;

    expect(end, "the run never ended").toBeDefined();
    expect(end.ok, end.error).toBe(true);
    expect(end.issues ?? []).toEqual([]);

    // Every node either ran or was skipped by a branch, and at least one output has something in it.
    const ran = new Set(
      events.filter((event) => event.type === "node-end").map((event) => (event as { nodeId: string }).nodeId),
    );
    const skipped = new Set(
      events.filter((event) => event.type === "node-skip").map((event) => (event as { nodeId: string }).nodeId),
    );
    for (const node of preset.nodes) {
      expect(ran.has(node.id) || skipped.has(node.id), `${node.id} neither ran nor was skipped`).toBe(true);
    }

    expect(Object.values(end.outputs).some((text) => text.trim() !== "")).toBe(true);
  });

  it("Web page digest reads the fetched page, not the URL", async () => {
    const preset = PRESETS.find((preset) => preset.id === "preset-web-summary")!;
    const events = await runPreset(preset, pageUrl);
    const fetched = events.find((event) => event.type === "node-end" && event.nodeId === "fetch") as { output: string };

    expect(fetched.output).toContain("Tributaries feed rivers.");
  });

  it("Support ticket triage takes the urgent branch when Claude says urgent", async () => {
    // The mock answers with the schema's first enum value, "urgent".
    const preset = PRESETS.find((preset) => preset.id === "preset-support-triage")!;
    const events = await runPreset(preset, sampleInput(preset));
    const skipped = events
      .filter((event) => event.type === "node-skip")
      .map((event) => (event as { nodeId: string }).nodeId);

    expect(skipped).toContain("reply");
    expect(skipped).not.toContain("escalate");
  });
});
