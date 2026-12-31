// Whole workflows, run through /api/run as the editor runs them, against the services in
// compose.test.yaml, with Claude mocked. Start the services first (see services.live.test.ts):
//   docker compose -f compose.test.yaml up -d --wait            (add --profile gitlab for GitLab)
//   npm run test:live
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Workflow } from "#lib/common/types.ts";
import { getRun, listRuns } from "#lib/server/storage/runs.ts";
import { chain, ended, node, outputOf, ranNodes, runWorkflow } from "./run-helpers";

// Claude is mocked (it repeats the start of its prompt), and the services are on 127.0.0.1.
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

process.loadEnvFile("docker/test-services/secrets.env");

const GITLAB = "http://127.0.0.1:8929";
const MAILPIT = "http://127.0.0.1:8025";
const START = "Start them with: docker compose -f compose.test.yaml up -d --wait";
const runId = Date.now().toString(36);

async function reachable(url: string) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "live-workflows-"));
  process.env.WORKFLOWS_DIR = path.join(temporaryFolder, "workflows");
  process.env.RUNS_DIR = path.join(temporaryFolder, "runs");
});
afterAll(async () => {
  delete process.env.WORKFLOWS_DIR;
  delete process.env.RUNS_DIR;
  await rm(temporaryFolder, {
    recursive: true,
    force: true,
  });
});

describe("Postgres → CSV → Email", () => {
  it("emails a plan's customers as CSV", async () => {
    if (!(await reachable(MAILPIT))) {
      throw new Error(`Mailpit isn't running. ${START}`);
    }

    const subject = `Customers on pro ${runId}`;
    const workflow: Workflow = {
      id: `report-${runId}`,
      name: "Customer report",
      description: "",
      nodes: [
        node("trigger", "trigger"),
        node(
          "query",
          "database",
          {
            engine: "postgres",
            connectionSecret: "DATABASE_URL",
            query: "SELECT name, email FROM customers WHERE plan = $1 ORDER BY id",
            params: "{{input}}",
          },
          200,
        ),
        node("csv", "csv", { direction: "format" }, 400),
        node(
          "email",
          "email",
          {
            to: "team@example.com",
            from: "reports@example.com",
            subject,
            body: "Customers:\n\n{{input}}",
            smtpSecret: "SMTP_URL",
          },
          600,
        ),
        node("out", "output", {}, 800),
      ],
      edges: chain("trigger>query", "query>csv", "csv>email", "email>out"),
    };

    const events = await runWorkflow(workflow, "pro");

    expect(ended(events), JSON.stringify(events.filter((event) => event.type.endsWith("error")))).toMatchObject({
      ok: true,
    });
    expect(outputOf(events, "csv")).toBe(
      "name,email\nAda Byron,ada@example.com\nKatherine Johnson,katherine@example.com",
    );

    const found = await (
      await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`)
    ).json();

    expect(found.messages).toHaveLength(1);

    const message = await (await fetch(`${MAILPIT}/api/v1/message/${found.messages[0].ID}`)).json();

    expect(message.To).toEqual([{ Name: "", Address: "team@example.com" }]);
    expect(message.Text).toContain("Ada Byron,ada@example.com");
    expect(message.Text).toContain("Katherine Johnson,katherine@example.com");

    // The run is in the workflow's history.
    const [summary] = await listRuns(workflow.id);

    expect(summary).toMatchObject({ ok: true });
    expect((await getRun(workflow.id, summary.id))?.input).toBe("pro");
  });
});

describe.skipIf(!(await reachable(`${GITLAB}/-/readiness`)))("GitLab merge request review", () => {
  const token = () => process.env.SECRET_GITLAB_TOKEN!;
  const api = (
    path: string,
    init: RequestInit = {},
  ) =>
    fetch(`${GITLAB}/api/v4/projects/root%2Fsandbox${path}`, {
      ...init,
      headers: { "PRIVATE-TOKEN": token(), "Content-Type": "application/json" },
    });

  /** Pushes a change on a new branch and opens a merge request for it; returns its number. */
  async function openMergeRequest(name: string): Promise<number> {
    const branch = `review-${name}-${runId}`;
    const commit = await api("/repository/commits", {
      method: "POST",
      body: JSON.stringify({
        branch,
        start_branch: "main",
        commit_message: `Add ${branch}.txt`,
        actions: [{ action: "create", file_path: `${branch}.txt`, content: "hello\n" }],
      }),
    });

    expect(commit.status).toBe(201);
    const mergeRequest = await api("/merge_requests", {
      method: "POST",
      body: JSON.stringify({
        source_branch: branch,
        target_branch: "main",
        title: `Review ${name} ${runId}`,
      }),
    });

    expect(mergeRequest.status).toBe(201);

    return (await mergeRequest.json()).iid;
  }

  const git = (config: Record<string, unknown>) => ({
    provider: "gitlab",
    baseUrl: `${GITLAB}/api/v4`,
    repo: "root/sandbox",
    tokenSecret: "GITLAB_TOKEN",
    ...config,
  });

  /** Get the merge request → Claude reviews it → comment the review → ask a person → merge. */
  const reviewWorkflow = (id: string): Workflow => ({
    id,
    name: "Review and merge",
    description: "",
    nodes: [
      node("trigger", "trigger"),
      node(
        "get",
        "git",
        git({
          action: "get-pr",
          number: "{{input}}",
        }),
        200,
      ),
      node("review", "claude", { prompt: "Review this merge request:\n{{input}}" }, 400),
      node(
        "comment",
        "git",
        git({
          action: "comment-pr",
          number: "{{node.trigger}}",
          body: "{{input}}",
        }),
        600,
      ),
      node(
        "ask",
        "approval",
        {
          message: "Merge !{{node.trigger}}?",
          timeoutMinutes: 5,
        },
        800,
      ),
      node(
        "merge",
        "git",
        git({
          action: "merge-pr",
          number: "{{node.trigger}}",
          mergeMethod: "squash",
        }),
        1000,
      ),
      node("out", "output", {}, 1200),
    ],
    edges: chain("trigger>get", "get>review", "review>comment", "comment>ask", "ask>merge:approved", "merge>out"),
  });

  async function notes(number: number): Promise<string[]> {
    return ((await (await api(`/merge_requests/${number}/notes`)).json()) as { body: string }[]).map(
      (note) => note.body,
    );
  }

  it("reviews, comments, and merges once a person approves", async () => {
    const number = await openMergeRequest("approved");
    const events = await runWorkflow(reviewWorkflow(`review-yes-${runId}`), String(number), true);

    expect(ended(events), JSON.stringify(events.filter((event) => event.type.endsWith("error")))).toMatchObject({
      ok: true,
    });

    const waiting = events.find((event) => event.type === "node-waiting") as { message: string };

    expect(waiting.message).toBe(`Merge !${number}?`);
    expect(ranNodes(events)).toEqual(["trigger", "get", "review", "comment", "ask", "merge", "out"]);

    // The mock Claude quotes the start of its prompt, which held the merge request's diff.
    expect(outputOf(events, "review")).toContain("Review this merge request");
    expect(await notes(number)).toContainEqual(expect.stringContaining("Review this merge request"));
    expect((await (await api(`/merge_requests/${number}`)).json()).state).toBe("merged");
  }, 60_000);

  it("doesn't merge when the person rejects", async () => {
    const number = await openMergeRequest("rejected");
    const events = await runWorkflow(reviewWorkflow(`review-no-${runId}`), String(number), false);

    expect(ended(events)).toMatchObject({ ok: true });
    expect(ranNodes(events)).not.toContain("merge");
    expect(events).toContainEqual({
      type: "node-skip",
      nodeId: "merge",
    });
    expect((await (await api(`/merge_requests/${number}`)).json()).state).toBe("opened");
  }, 60_000);
});
