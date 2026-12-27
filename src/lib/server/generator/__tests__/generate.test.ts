import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/node-catalog.ts";
import type { Workflow } from "#lib/common/types.ts";

const env = vi.hoisted(() => ({
  MOCK_CLAUDE: false,
  ANTHROPIC_API_KEY: "test-key",
  CLAUDE_SIGN_IN: "api",
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));
vi.mock("$app/env/private", () => env);

// The model is faked: each call returns the next queued reply and records what it was asked.
const asked: { prompt: string; system: string; model: string }[] = [];
const replies: string[] = [];
vi.mock("#lib/server/claude/client.ts", () => ({
  runClaude: vi.fn(async (config: { model: string }, prompt: string, system: string) => {
    asked.push({ prompt, system, model: config.model });
    return { text: replies.shift() ?? "", meta: { inputTokens: 100, outputTokens: 50 } };
  }),
}));

const { extractJson, generateWorkflow, explainWorkflow } = await import("#lib/server/generator/generate.ts");
const { NODE_GUIDE, workflowFormat } = await import("#lib/server/generator/format.ts");

const signal = () => new AbortController().signal;
const node = (id: string, kind: string, config: Record<string, unknown> = {}, label = id) => ({
  id,
  data: { kind, label, config },
});
const edge = (source: string, target: string, sourceHandle: string | null = null) => ({
  id: `${source}-${target}`,
  source,
  target,
  sourceHandle,
});
const good = {
  workflow: {
    name: "Feed to Slack",
    description: "Posts the newest item of a feed to Slack.",
    nodes: [
      node("trigger", "trigger"),
      node("feed", "rss", { url: "https://example.com/feed.xml", limit: 1 }, "Read the feed"),
      node("post", "slack", { text: "{{input}}", webhookSecret: "TEAM_SLACK_URL" }, "Post to Slack"),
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
    if (result.kind !== "workflow") throw new Error("expected a workflow");
    expect(result.workflow.nodes.map((n) => n.id)).toEqual(["trigger", "feed", "post", "done"]);
    // Laid out left to right, with defaults filled in for settings the model left out.
    const xs = result.workflow.nodes.map((n) => n.position.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(new Set(xs).size).toBe(4);
    expect(result.workflow.nodes[1].data.config).toMatchObject({ url: "https://example.com/feed.xml", limit: 1 });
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
    expect(extractJson('text {"a": "has } brace", "b": {"c": 1}} more')).toEqual({ a: "has } brace", b: { c: 1 } });
  });

  it("sends problems back to the model, which fixes them", async () => {
    const broken = structuredClone(good);
    broken.workflow.nodes[1].data.kind = "rss-reader";
    replies.push(JSON.stringify(broken), JSON.stringify(good));
    const result = await generateWorkflow({ description: "feed to slack please" }, signal());
    expect(result).toMatchObject({ kind: "workflow", attempts: 2, problems: [] });
    expect(asked[1].prompt).toContain("It has these problems:\n- nodes[1].data.kind must be one of:");
  });

  it("shows what's left after the fixes run out, or fails when there's never a workflow", async () => {
    const noOutput = structuredClone(good);
    noOutput.workflow.edges.push(edge("feed", "missing"));
    replies.push(JSON.stringify(noOutput), JSON.stringify(noOutput), JSON.stringify(noOutput));
    const result = await generateWorkflow({ description: "feed to slack please" }, signal());
    expect(result).toMatchObject({ kind: "workflow", attempts: 3 });
    if (result.kind === "workflow") expect(result.problems.length).toBeGreaterThan(0);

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
      nodes: good.workflow.nodes.map((n, i) => ({
        ...n,
        type: "workflow",
        position: { x: i * 100, y: 7 },
        data: { ...n.data, config: { ...NODE_DEFAULTS[n.data.kind as "rss"].config, ...n.data.config } },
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
    const result = await generateWorkflow({ description: "Ask before posting", current }, signal());
    if (result.kind !== "workflow") throw new Error("expected a workflow");
    expect(result.workflow.nodes.find((n) => n.id === "feed")?.position).toEqual({ x: 100, y: 7 });
    expect(result.workflow).not.toHaveProperty("schedule");
    expect(result.review.some((r) => r.note.includes("without an Approval"))).toBe(false);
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
    expect(result).toMatchObject({ kind: "workflow", problems: [] });
    expect(asked).toEqual([]);
    const explained = await explainWorkflow(good.workflow as unknown as Workflow, {}, signal());
    expect(explained.text).toBe("Mock: this workflow runs Read the feed, then Post to Slack, then done.");
  });
});

describe("workflows from MCP clients", async () => {
  const { createFromClient } = await import("#lib/server/generator/generate.ts");
  const saved: Workflow[] = [];
  const save = async (w: Workflow) => (saved.push(w), w);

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
    expect(new Set(saved[0].nodes.map((n) => n.position.x)).size).toBe(4);
  });

  it("returns the problems instead of saving a broken one", async () => {
    saved.length = 0;
    const result = await createFromClient({ name: "Broken", nodes: [node("a", "nope")], edges: [] }, save);
    expect(result).toEqual({ ok: false, problems: [expect.stringContaining("nodes[0].data.kind must be one of")] });
    expect(saved).toEqual([]);
  });
});
