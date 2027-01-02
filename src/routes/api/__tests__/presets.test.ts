// Runs every preset end to end through /api/run, as the editor runs it, with Claude mocked. The
// schema test only checks presets are valid; this one catches a node change that quietly breaks one.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Preset, RunEvent, Workflow } from "#lib/common/types";
import { decide } from "#lib/server/engine/approvals.ts";
import { runCode } from "#lib/server/nodes/logic/code.ts";
import { PRESETS } from "#lib/server/presets";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import { newGithubRepository, repositorySettings } from "#lib/testing/repositories.ts";
import * as run from "../run/+server";

// Claude is mocked: it quotes the start of its prompt, or returns sample JSON matching the schema
// (the first value of each enum). The Web page digest preset fetches a page from 127.0.0.1, and the Git nodes
// call a stand-in for GitHub there.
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

// Slack's webhooks must be https://, so the message is caught here instead of by the stand-in server.
const slackMessages = vi.hoisted(() => [] as string[]);

vi.mock("#lib/server/nodes/messaging/chat-webhook.ts", () => ({
  postChatMessage: async ({ text }: { text: string }) => {
    slackMessages.push(text);
  },
}));

// No database or mail server here.
vi.mock("#lib/server/nodes/database/database.ts", () => ({
  parseParams: () => [],
  runQuery: async () => ({ text: '[{ "week": "2027-01-04", "orders": 3 }]', meta: {} }),
}));
vi.mock("#lib/server/nodes/messaging/email.ts", () => ({ sendEmail: async () => ({ recipients: 2 }) }));

const PAGE =
  "<html><head><title>Rivers</title></head><body><nav>Menu</nav><p>Tributaries feed rivers.</p></body></html>";

const ISSUES = [
  { number: 7, title: "Crash <!channel> on save", html_url: "https://github.com/acme/shop/issues/7", labels: [] },
  {
    number: 8,
    title: "Add a button",
    html_url: "https://github.com/acme/shop/pull/8",
    labels: [],
    pull_request: {},
  },
];

/** What the stand-in for GitHub answers, by method and path. */
const GITHUB: Record<string, unknown> = {
  "GET /repos/acme/shop/pulls/42": { number: 42, title: "Round prices", body: null, state: "open" },
  "POST /repos/acme/shop/issues/42/comments": { html_url: "https://github.com/acme/shop/pull/42#issuecomment-1" },
  "GET /repos/acme/shop/issues": ISSUES,
  "GET /repos/acme/empty/issues": [],
  "GET /repos/acme/shop/issues/7": { ...ISSUES[0], body: "It crashes." },
  "GET /repos/acme/shop/issues/7/comments": [],
};

const RUN = {
  id: 5,
  head_branch: "main",
  conclusion: "failure",
  html_url: "https://github.com/acme/shop/actions/runs/5",
  repository: { full_name: "acme/shop", html_url: "https://github.com/acme/shop" },
  head_repository: { full_name: "acme/shop" },
};

Object.assign(GITHUB, {
  "GET /repos/acme/shop/actions/runs/5": RUN,
  "GET /repos/acme/shop/actions/runs/5/jobs": { jobs: [{ id: 6, name: "test", conclusion: "failure", steps: [] }] },
  "GET /repos/acme/shop/actions/jobs/6/logs": "2027-01-01T10:00:00.1234567Z boom",
  "GET /advisories": [{ ghsa_id: "GHSA-1", severity: "high", summary: "Bad", html_url: "https://example.com/1" }],
  "GET /search/issues": { items: [{ number: 3, title: "Round prices", labels: [], body: null }] },
  "POST /repos/acme/shop/releases": { html_url: "https://github.com/acme/shop/releases/untagged-1" },
});

/** The preset's inputs here, for those without a sample input that works offline. */
const INPUTS: Record<string, () => string> = {
  "preset-web-summary": () => pageUrl,
  "preset-pull-request-review": () => "https://github.com/acme/shop/pull/42/files",
  "preset-issue-triage": () => "acme/shop",
  // The mocked plan has no changes, so this stops after planning; ticket-to-prs.test.ts goes further.
  "preset-ticket-to-prs": () => "https://github.com/acme/shop/issues/7\nshop",
  "preset-fix-failing-ci": () => "https://github.com/acme/shop/actions/runs/5/job/6",
  "preset-dependency-updates": () => "shop",
  "preset-docs-check": () => "shop",
  "preset-missing-tests": () => "acme/shop",
  "preset-code-security-review": () => "shop",
  "preset-release-notes": () => "acme/shop\n2027-01-01\nv1.2.0",
  "preset-meeting-tickets": () => "acme/shop\nAnn will fix the rounding by Friday.",
  "preset-weekly-data-report": () => "ann@example.com, bo@example.com",
};

let server: Server;
let baseUrl: string;
let pageUrl: string;
/** The comments posted to the stand-in for GitHub. */
const comments: string[] = [];

beforeAll(async () => {
  vi.stubEnv("SECRET_GITHUB_TOKEN", "github-test-token");
  server = createServer(async (request, response) => {
    const path = request.url!.split("?")[0];
    if (path === "/rivers") {
      response.writeHead(200, { "content-type": "text/html" }).end(PAGE);
      return;
    }

    if (request.headers.accept?.endsWith(".diff")) {
      response.end("--- a/price.js\n+++ b/price.js\n+return Math.round(price);");
      return;
    }

    if (request.method === "POST") {
      const body = (await request.toArray()).join("");

      comments.push((JSON.parse(body) as { body: string }).body);
    }

    const answer = GITHUB[`${request.method} ${path}`];

    response.writeHead(answer ? 200 : 404).end(JSON.stringify(answer ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  pageUrl = `${baseUrl}/rivers`;
  // The stand-in takes the place of every server the presets' addresses name.
  vi.stubEnv("GIT_SERVERS", `github.com github ${baseUrl}; gitlab.com gitlab GITHUB_TOKEN ${baseUrl}`);
});

beforeEach(async () => {
  await writeRepositories({
    repositories: [repositorySettings({ folder: newGithubRepository("acme/shop").folder })],
  });
  comments.length = 0;
  slackMessages.length = 0;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  server.close();
});

const presetCalled = (id: string) => PRESETS.find((preset) => preset.id === id)!;

/** The workflow a preset opens as, with its Git nodes calling the stand-in. */
function workflowOf(preset: Preset): Workflow {
  const { category: _category, ...workflow } = structuredClone(preset);
  for (const { data } of workflow.nodes) {
    if (data.kind === "http") {
      data.config.url = data.config.url.replace("https://api.github.com", baseUrl);
    }
  }

  return workflow;
}

const outputOf = (
  events: RunEvent[],
  nodeId: string,
) => (events.find((event) => event.type === "node-end" && event.nodeId === nodeId) as { output: string }).output;

const errorsIn = (events: RunEvent[]) =>
  events.filter((event) => event.type === "node-error").map((event) => (event as { error: string }).error);

/** Runs a preset to the end, answering its approvals. */
async function runPreset(
  preset: Preset,
  input: string,
  approved = true,
): Promise<RunEvent[]> {
  const request = new Request("http://localhost:3000/api/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      workflow: workflowOf(preset),
      input,
    }),
  });
  const response = await (run.POST as unknown as (event: unknown) => Promise<Response>)({ request });

  expect(response.status).toBe(200);

  const events: RunEvent[] = [];
  let unread = "";
  for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
    const lines = (unread + text).split("\n");

    unread = lines.pop()!;
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line) as RunEvent;

      events.push(event);
      if (event.type === "node-waiting") {
        decide(event.approvalId, approved);
      }
    }
  }

  return events;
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
    const input = INPUTS[preset.id]?.() ?? sampleInput(preset);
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

describe("Pull request review", () => {
  const preset = presetCalled("preset-pull-request-review");

  it("posts the comment that was approved", async () => {
    const events = await runPreset(preset, "https://github.com/acme/shop/pull/42");

    expect(comments).toEqual([outputOf(events, "comment")]);
    expect(outputOf(events, "change")).toContain("+return Math.round(price);");
  });

  it("posts nothing when the comment is rejected", async () => {
    const events = await runPreset(preset, "https://github.com/acme/shop/pull/42", false);

    expect(comments).toEqual([]);
    expect(outputOf(events, "out-rejected")).toBe(outputOf(events, "comment"));
  });

  it("reads and answers a GitLab merge request in a subgroup", async () => {
    const project = "/projects/group%2Fsub%2Fshop/merge_requests/3";

    GITHUB[`GET ${project}/changes`] = {
      iid: 3,
      title: "Round prices",
      changes: [{ new_path: "price.js", diff: "+round" }],
    };
    GITHUB[`POST ${project}/notes`] = { id: 1 };

    const events = await runPreset(preset, "https://gitlab.com/group/sub/shop/-/merge_requests/3#note_1");

    expect(errorsIn(events)).toEqual([]);
    expect(outputOf(events, "change")).toContain("--- price.js\n+round");
    expect(comments).toEqual([outputOf(events, "comment")]);
  });

  it("says what to enter when the address is missing or something else", async () => {
    expect(errorsIn(await runPreset(preset, ""))[0]).toContain("Enter a pull request's address");
    expect(errorsIn(await runPreset(preset, "https://github.com/acme/shop/issues/42"))[0]).toContain(
      "isn't the address of a pull request",
    );
  });

  it("sends nothing to a server that isn't known", async () => {
    expect(errorsIn(await runPreset(preset, "https://git.example.com/acme/shop/pull/42"))[0]).toContain(
      "git.example.com isn't a Git server this app knows",
    );
  });
});

describe("Issue triage", () => {
  const preset = presetCalled("preset-issue-triage");

  /** Runs the digest step on its own, with ratings as a model would give them. */
  const digestOf = async (ratings: unknown[]) => {
    const { code } = preset.nodes.find((node) => node.id === "digest")!.data.config as { code: string };
    const issues = [
      { number: 7, title: "Crash on save", url: "https://example.com/7", labels: ["bug"] },
      { number: 9, title: "Saving crashes", url: "https://example.com/9", labels: [] },
    ];
    const input = JSON.stringify({
      repo: "acme/shop",
      issues,
      ratings: { issues: ratings },
    });

    return (await runCode(code, input, 5)).text;
  };

  it("lists issues the model left out, without pull requests or Slack mentions from titles", async () => {
    await runPreset(preset, "https://github.com/acme/shop/issues");

    // The mocked model rates nothing.
    expect(slackMessages).toEqual([
      "*Open issues in acme/shop* (1)\n\n*Not rated*\n• <https://github.com/acme/shop/issues/7|#7> Crash &lt;!channel&gt; on save",
    ]);
  });

  it("groups by priority, and drops issues and duplicates that don't exist", async () => {
    const rating = { priority: "high", reason: "Loses work.", suggestedLabels: ["bug", "editor"] };
    const digest = await digestOf([
      { ...rating, number: 7, possibleDuplicates: [7, 9, 404] },
      { ...rating, number: 404, possibleDuplicates: [] },
    ]);

    expect(digest).toBe(
      [
        "*Open issues in acme/shop* (2)",
        "*High priority*\n• <https://example.com/7|#7> Crash on save\n    Loses work.\n    Suggested labels: editor\n    May repeat: <https://example.com/9|#9>",
        "*Not rated*\n• <https://example.com/9|#9> Saving crashes",
      ].join("\n\n"),
    );
  });

  it("posts nothing when there are no open issues", async () => {
    const events = await runPreset(preset, "acme/empty");

    expect(slackMessages).toEqual([]);
    expect(outputOf(events, "out-none")).toBe("[]");
  });
});
