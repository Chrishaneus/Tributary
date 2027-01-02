import { NODE_DEFAULTS } from "#lib/common/constants";
import type { Workflow } from "#lib/common/types";
import { edge } from "#lib/testing/workflow-builders.ts";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({
  MOCK_CLAUDE: false,
  ANTHROPIC_API_KEY: "test-key",
  CLAUDE_SIGN_IN: "api",
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

vi.mock("$app/env/private", () => env);

// The model is faked: each call returns the next queued reply and records what it was asked.
const asked: {
  prompt: string;
  system: string;
  model: string;
}[] = [];

const replies: string[] = [];

vi.mock("#lib/server/claude/client.ts", () => ({
  runClaude: vi.fn(
    async ({ config, prompt, system }: { config: { model: string }; prompt: string; system: string }) => {
      asked.push({
        prompt,
        system,
        model: config.model,
      });
      return { text: replies.shift() ?? "", meta: { inputTokens: 100, outputTokens: 50 } };
    },
  ),
}));

const { explainWorkflow } = await import("#lib/server/generator/explain.ts");
const { generateWorkflow } = await import("#lib/server/generator/generate.ts");
const { extractJson } = await import("#lib/server/generator/reply.ts");
const { likelyKinds, NODE_GUIDE, workflowFormat } = await import("#lib/server/generator/format.ts");
const { streamed } = await import("#lib/server/generator/stream.ts");

const signal = () => new AbortController().signal;
/** A node as a model writes it: without the settings it leaves out, or a kind that doesn't exist. */
const node = (
  id: string,
  kind: string,
  config: Record<string, unknown> = {},
  label = id,
) => ({
  id,
  data: { kind, label, config },
});

const good = {
  workflow: {
    name: "Feed to Slack",
    description: "Posts the newest item of a feed to Slack.",
    nodes: [
      node("trigger", "trigger"),
      node(
        "feed",
        "rss",
        {
          url: "https://example.com/feed.xml",
          limit: 1,
        },
        "Read the feed",
      ),
      node(
        "post",
        "slack",
        {
          text: "{{input}}",
          webhookSecret: "TEAM_SLACK_URL",
        },
        "Post to Slack",
      ),
      node("done", "output", { label: "Posted" }),
    ],
    edges: [edge("trigger", "feed"), edge("feed", "post"), edge("post", "done")],
  },
  summary: "Reads a feed and posts it.",
  review: [
    { node: "feed", note: "Check the feed's address." },
    { node: "ghost", note: "Not a node." },
  ],
};

beforeEach(() => {
  asked.length = 0;
  replies.length = 0;
  env.MOCK_CLAUDE = false;
  process.env.SECRET_SLACK_WEBHOOK_URL = "https://hooks.example.com/x";
});

describe("the workflow format", () => {
  it("describes every node kind, its settings and the secrets that exist, never their values", () => {
    const format = workflowFormat(["SLACK_WEBHOOK_URL"]);
    for (const kind of Object.keys(NODE_DEFAULTS)) {
      expect(format, kind).toContain(`### ${kind} (`);
      expect(NODE_GUIDE[kind as keyof typeof NODE_GUIDE], kind).toBeTruthy();
    }

    expect(format).toContain("Secrets that exist: SLACK_WEBHOOK_URL.");
    expect(format).not.toContain("hooks.example.com");
    expect(format).toContain('"name":"Support ticket triage"');
  });
});

describe("generating a workflow", () => {
  it("opens a good reply laid out, with the model's review notes, a note on sending without approval, and missing secrets", async () => {
    replies.push(JSON.stringify(good));
    const result = await generateWorkflow({ description: "Post the newest item of my feed to Slack" }, signal());
    if (result.kind !== "workflow") {
      throw new Error("expected a workflow");
    }

    expect(result.workflow.nodes.map((node) => node.id)).toEqual(["trigger", "feed", "post", "done"]);

    // Laid out left to right, with defaults filled in for settings the model left out.
    const columns = result.workflow.nodes.map((node) => node.position.x);

    expect(columns).toEqual([...columns].sort((first, second) => first - second));
    expect(new Set(columns).size).toBe(4);
    expect(result.workflow.nodes[1].data.config).toMatchObject({
      url: "https://example.com/feed.xml",
      limit: 1,
    });
    expect(result).toMatchObject({
      summary: "Reads a feed and posts it.",
      problems: [],
      attempts: 1,
      missingSecrets: ["TEAM_SLACK_URL"],
      review: [
        { node: "feed", label: "Read the feed", note: "Check the feed's address." },
        { node: "post", label: "Post to Slack", note: expect.stringContaining("without an Approval step") },
      ],
    });

    expect(asked[0].model).toBe("claude-opus-5-5");
    expect(asked[0].system).toContain("Secrets that exist: SLACK_WEBHOOK_URL.");
    expect(asked[0].prompt).toContain("<description>\nPost the newest item of my feed to Slack\n</description>");
  });

  it("finds the JSON in a reply wrapped in prose and a code fence", async () => {
    replies.push(`Sure! Here's the workflow:\n\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\`\nLet me know.`);
    const result = await generateWorkflow({ description: "feed to slack please" }, signal());

    expect(result.kind).toBe("workflow");
    expect(extractJson('text {"a": "has } brace", "b": {"c": 1}} more')).toEqual({
      a: "has } brace",
      b: { c: 1 },
    });
  });

  it("sends problems back to the model, which fixes them", async () => {
    const broken = structuredClone(good);

    broken.workflow.nodes[1].data.kind = "rss-reader";
    replies.push(JSON.stringify(broken), JSON.stringify(good));

    const result = await generateWorkflow({ description: "feed to slack please" }, signal());

    expect(result).toMatchObject({
      kind: "workflow",
      attempts: 2,
      problems: [],
    });
    expect(asked[1].prompt).toContain("It has these problems:\n- nodes[1].data.kind must be one of:");
  });

  it("shows what's left after the fixes run out, or fails when there's never a workflow", async () => {
    const noOutput = structuredClone(good);

    noOutput.workflow.edges.push(edge("feed", "missing"));
    replies.push(JSON.stringify(noOutput), JSON.stringify(noOutput), JSON.stringify(noOutput));

    const result = await generateWorkflow({ description: "feed to slack please" }, signal());

    expect(result).toMatchObject({
      kind: "workflow",
      attempts: 3,
    });
    if (result.kind === "workflow") {
      expect(result.problems.length).toBeGreaterThan(0);
    }

    replies.push("I can't do that.", "Still no.", "No.");
    await expect(generateWorkflow({ description: "feed to slack please" }, signal())).rejects.toThrow(
      "The model didn't return a workflow this app can open: The reply has no JSON object in it.",
    );
  });

  it("passes the model's questions on, and the person's answers back", async () => {
    replies.push(JSON.stringify({ questions: ["Which feed?", "Which channel?"] }));
    expect(await generateWorkflow({ description: "post news to slack" }, signal())).toMatchObject({
      kind: "questions",
      questions: ["Which feed?", "Which channel?"],
    });
    replies.push(JSON.stringify(good));
    await generateWorkflow(
      {
        description: "post news to slack",
        answers: [{ question: "Which feed?", answer: "https://example.com/feed.xml" }],
      },
      signal(),
    );
    expect(asked[1].prompt).toContain("Q: Which feed?\nA: https://example.com/feed.xml");
  });

  it("changes a workflow, keeping the positions of the nodes it keeps, and without schedules or webhooks", async () => {
    const current: Workflow = {
      id: "wf1",
      name: "Feed to Slack",
      description: "",
      webhook: { token: "token-123" },
      schedule: { enabled: true, cron: "0 9 * * *", input: "" },
      nodes: good.workflow.nodes.map((node, i) => ({
        ...node,
        type: "workflow",
        position: { x: i * 100, y: 7 },
        data: { ...node.data, config: { ...NODE_DEFAULTS[node.data.kind as "rss"].config, ...node.data.config } },
      })) as Workflow["nodes"],
      edges: good.workflow.edges,
    };

    const changed = structuredClone(good);

    changed.workflow.nodes.splice(2, 0, node("check", "approval", { message: "Post this?" }, "Check first"));
    changed.workflow.edges = [
      edge("trigger", "feed"),
      edge("feed", "check"),
      edge("check", "post", "approved"),
      edge("post", "done"),
    ];
    (changed.workflow as Record<string, unknown>).schedule = { enabled: true, cron: "* * * * *", input: "" };
    replies.push(JSON.stringify(changed));

    const result = await generateWorkflow(
      {
        description: "Ask before posting",
        current,
      },
      signal(),
    );
    if (result.kind !== "workflow") {
      throw new Error("expected a workflow");
    }

    expect(result.workflow.nodes.find((node) => node.id === "feed")?.position).toEqual({
      x: 100,
      y: 7,
    });
    expect(result.workflow).not.toHaveProperty("schedule");
    expect(result.review.some((note) => note.note.includes("without an Approval"))).toBe(false);

    // The model sees the workflow without its webhook token, positions or default settings.
    expect(asked[0].prompt).toContain("<current-workflow>");
    expect(asked[0].prompt).not.toContain("token-123");
    expect(asked[0].prompt).not.toContain('"position"');
    expect(asked[0].prompt).toContain('"config":{"url":"https://example.com/feed.xml","limit":1}');
  });

  it("asks for questions or builds a small workflow in mock mode", async () => {
    env.MOCK_CLAUDE = true;
    expect((await generateWorkflow({ description: "slack" }, signal())).kind).toBe("questions");

    const result = await generateWorkflow({ description: "Summarize the input in one line" }, signal());

    expect(result).toMatchObject({
      kind: "workflow",
      problems: [],
    });
    expect(asked).toEqual([]);

    const explained = await explainWorkflow({
      workflow: good.workflow as unknown as Workflow,
      options: {},
      signal: signal(),
    });

    expect(explained.text).toBe("Mock: this workflow runs Read the feed, then Post to Slack, then done.");
  });
});

describe("workflows from MCP clients", async () => {
  const { createFromClient } = await import("#lib/server/generator/create-from-client.ts");
  const saved: Workflow[] = [];
  const save = async (workflow: Workflow) => (saved.push(workflow), workflow);

  it("saves a checked workflow, laid out and switched off", async () => {
    const result = await createFromClient(
      {
        workflow: {
          ...good.workflow,
          schedule: { enabled: true, cron: "* * * * *", input: "" },
          mcp: { enabled: true },
        },
      },
      save,
    );

    expect(result.ok).toBe(true);
    expect(saved[0].id).toMatch(/^wf-/);
    expect(saved[0]).not.toHaveProperty("schedule");
    expect(saved[0]).not.toHaveProperty("mcp");
    expect(new Set(saved[0].nodes.map((node) => node.position.x)).size).toBe(4);
  });

  it("returns the problems instead of saving a broken one", async () => {
    saved.length = 0;
    const result = await createFromClient(
      {
        name: "Broken",
        nodes: [node("a", "nope")],
        edges: [],
      },
      save,
    );

    expect(result).toEqual({
      ok: false,
      problems: [expect.stringContaining("nodes[0].data.kind must be one of")],
    });
    expect(saved).toEqual([]);
  });
});

describe("short instructions, for models with a small context", () => {
  it("describe in full only the kinds a description needs, and list the rest in a line each", () => {
    const kinds = likelyKinds("Every morning read the RSS feed and post the top three items to Slack");

    expect(kinds).toEqual(expect.arrayContaining(["trigger", "output", "claude", "rss", "slack", "limit"]));
    expect(kinds).not.toContain("tiktok");
    expect(likelyKinds("fix it", ["git"])).toContain("git");

    const full = workflowFormat();
    const short = workflowFormat([], { only: kinds });

    expect(short.length).toBeLessThan(full.length / 2);
    expect(short).toContain("### slack (Slack message)");
    expect(short).not.toContain("### tiktok (TikTok)");
    expect(short).toContain("- tiktok (TikTok): Post a video");
  });

  it("are what the model gets when asked for", async () => {
    replies.push(JSON.stringify(good));
    await generateWorkflow(
      {
        description: "Post my feed's newest item to Slack",
        compact: true,
      },
      signal(),
    );
    expect(asked[0].system).toContain("### Other kinds");
    expect(asked[0].system).toContain("### rss (RSS feed)");
    expect(asked[0].system).not.toContain("### tiktok (TikTok)");
  });
});

describe("progress", () => {
  it("says what the generator is doing, round by round, and passes the model's text on", async () => {
    const broken = structuredClone(good);

    broken.workflow.nodes[1].data.kind = "rss-reader";
    replies.push(JSON.stringify(broken), JSON.stringify(good));

    const events: {
      type: string;
      text: string;
    }[] = [];

    await generateWorkflow({ description: "feed to slack please" }, signal(), (event) => events.push(event));
    expect(events.filter((event) => event.type === "status").map((event) => event.text)).toEqual([
      "Asking the model…",
      "Asking the model to fix 1 problem (round 1 of 2)…",
    ]);
  });

  it("streams events, then the result or the error, as lines of JSON", async () => {
    const read = async (response: Response) =>
      (await response.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));

    const ok = streamed(new Request("http://localhost/x"), async (_signal, emit) => {
      emit({
        type: "status",
        text: "Working",
      });
      return { done: true };
    });

    expect(ok.headers.get("content-type")).toContain("application/x-ndjson");
    expect(await read(ok)).toEqual([
      { type: "status", text: "Working" },
      { type: "result", result: { done: true } },
    ]);
    process.env.SECRET_GENERATOR_TEST = "very-secret-value";
    const failed = streamed(new Request("http://localhost/x"), async () => {
      throw new Error("Refused very-secret-value");
    });

    expect(await read(failed)).toEqual([{ type: "error", message: "Refused [secret GENERATOR_TEST]" }]);
    delete process.env.SECRET_GENERATOR_TEST;
  });
});
