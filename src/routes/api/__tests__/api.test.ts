import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isHttpError } from "@sveltejs/kit";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handle } from "../../../hooks.server";
import * as one from "../workflows/[id]/+server";
import * as list from "../workflows/+server";
import * as run from "../run/+server";

vi.mock("#lib/server/claude/client.ts", () => ({ runClaude: vi.fn() }));
vi.mock("#lib/server/claude/models.ts", () => ({ listModels: vi.fn() }));

const BASE = "http://localhost:3000";
let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "workflows-"));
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

const json = (
  method: string,
  body: unknown,
  contentType = "application/json",
) =>
  new Request(`${BASE}/api/x`, {
    method,
    headers: { "content-type": contentType },
    body: JSON.stringify(body),
  });

// Endpoints are called directly with the parts of the SvelteKit event they use.
const call = <T>(
  handler: unknown,
  event: Record<string, unknown>,
) => (handler as (event: unknown) => Promise<T>)(event);

/** Returns the HTTP status an endpoint answers with, whether it returns or throws. */
async function statusOf(call: () => Promise<Response>): Promise<number> {
  try {
    return (await call()).status;
  } catch (error) {
    if (isHttpError(error)) {
      return error.status;
    }

    throw error;
  }
}

const workflow = {
  id: "ignored",
  name: "Saved",
  description: "",
  nodes: [
    {
      id: "t",
      type: "workflow",
      position: { x: 0, y: 0 },
      data: { kind: "trigger", label: "T", config: { sampleInput: "s" } },
    },
  ],
  edges: [],
};

describe("/api/workflows", () => {
  it("saves, lists, reads and deletes a workflow", async () => {
    const saved = await call<Response>(one.PUT, {
      params: { id: "wf-1" },
      request: json("PUT", workflow),
    });

    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      id: "wf-1",
      name: "Saved",
    });

    const listed = await (await call<Response>(list.GET, {})).json();

    expect(listed.map((workflow: { id: string }) => workflow.id)).toEqual(["wf-1"]);

    const read = await call<Response>(one.GET, { params: { id: "wf-1" } });

    expect((await read.json()).name).toBe("Saved");

    expect((await call<Response>(one.DELETE, { params: { id: "wf-1" } })).status).toBe(204);
    expect(await statusOf(() => call(one.GET, { params: { id: "wf-1" } }))).toBe(404);
  });

  it("rejects ids that could escape the folder", async () => {
    expect(await statusOf(() => call(one.GET, { params: { id: "../etc" } }))).toBe(400);
    expect(
      await statusOf(() =>
        call(one.PUT, {
          params: { id: "a/b" },
          request: json("PUT", workflow),
        }),
      ),
    ).toBe(400);
  });

  it("rejects bodies that aren't JSON or aren't workflows", async () => {
    expect(
      await statusOf(() =>
        call(one.PUT, {
          params: { id: "x" },
          request: json("PUT", workflow, "text/plain"),
        }),
      ),
    ).toBe(415);
    expect(
      await statusOf(() =>
        call(one.PUT, {
          params: { id: "x" },
          request: json("PUT", { name: "no nodes" }),
        }),
      ),
    ).toBe(400);
  });
});

describe("/api/run", () => {
  it("streams run events as newline-delimited JSON", async () => {
    const response = await call<Response>(run.POST, {
      request: json("POST", {
        workflow,
        input: "hello",
      }),
    });

    expect(response.headers.get("content-type")).toContain("application/x-ndjson");

    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    expect(events[0].type).toBe("run-start");
    expect(events.at(-1)).toMatchObject({
      type: "run-end",
      ok: true,
    });
    expect(events).toContainEqual({
      type: "node-end",
      nodeId: "t",
      output: "hello",
    });
  });

  it("rejects a missing workflow", async () => {
    expect(await statusOf(() => call(run.POST, { request: json("POST", { input: "x" }) }))).toBe(400);
  });
});

describe("hooks.server handle", () => {
  const resolve = vi.fn(async () => new Response("ok"));
  const event = (
    method: string,
    pathname: string,
    origin?: string,
  ) => ({
    url: new URL(pathname, BASE),
    request: new Request(BASE + pathname, {
      method,
      headers: origin ? { origin } : {},
    }),
  });
  const handleRequest = (requestEvent: ReturnType<typeof event>) =>
    call<Response>(handle, {
      event: requestEvent,
      resolve,
    });

  it("blocks API writes from another site", async () => {
    expect((await handleRequest(event("DELETE", "/api/workflows/x", "https://evil.example"))).status).toBe(403);
    expect((await handleRequest(event("POST", "/api/run", "https://evil.example"))).status).toBe(403);
  });

  it("allows same-origin writes, reads, and requests without an Origin header", async () => {
    expect((await handleRequest(event("POST", "/api/run", BASE))).status).toBe(200);
    expect((await handleRequest(event("GET", "/api/workflows", "https://evil.example"))).status).toBe(200);
    expect((await handleRequest(event("POST", "/api/run"))).status).toBe(200);
  });
});

describe("request bodies", () => {
  it("answers 400 with the reason when a workflow is malformed", async () => {
    const bad = { ...workflow, nodes: [{ id: "t", data: { kind: "trigger", config: { sampleInput: 5 } } }] };
    try {
      await call(one.PUT, {
        params: { id: "x" },
        request: json("PUT", bad),
      });
      expect.unreachable();
    } catch (error) {
      expect(isHttpError(error) && error.status).toBe(400);
      expect(isHttpError(error) && error.body.message).toMatch(/sampleInput must be a string/);
    }

    expect(await statusOf(() => call(run.POST, { request: json("POST", { workflow: bad }) }))).toBe(400);
    expect(
      await statusOf(() =>
        call(run.POST, {
          request: json("POST", {
            workflow,
            input: 3,
          }),
        }),
      ),
    ).toBe(400);
  });
});

describe("/api/models", () => {
  it("falls back to the built-in list when the Models API can't be used", async () => {
    const { GET } = await import("../models/+server");
    const { listModels } = await import("#lib/server/claude/models.ts");

    vi.mocked(listModels).mockResolvedValueOnce({
      models: [{ id: "m", label: "M" }],
      source: "builtin",
    });
    const response = await call<Response>(GET, { url: new URL("http://localhost/api/models") });

    expect(await response.json()).toEqual({
      models: [{ id: "m", label: "M" }],
      source: "builtin",
    });
  });
});

describe("webhooks", async () => {
  const hook = await import("../hooks/[id]/+server");
  const toggle = await import("../workflows/[id]/webhook/+server");

  const echoWorkflow = {
    name: "Echo",
    nodes: [
      { id: "t", data: { kind: "trigger", config: {} } },
      { id: "tpl", data: { kind: "template", config: { template: "got {{input}}" } } },
      { id: "o", data: { kind: "output", config: { label: "Reply" } } },
    ],
    edges: [
      { id: "e1", source: "t", target: "tpl" },
      { id: "e2", source: "tpl", target: "o" },
    ],
  };

  const callHook = (
    id: string,
    token: string | null,
    body: unknown,
  ) =>
    call<Response>(hook.POST, {
      params: { id },
      request: new Request(`${BASE}/api/hooks/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      }),
    });

  it("runs a saved workflow when called with its token", async () => {
    await call(one.PUT, {
      params: { id: "hooked" },
      request: json("PUT", echoWorkflow),
    });
    const enabled = await (
      await call<Response>(toggle.POST, {
        params: { id: "hooked" },
        request: json("POST", { enabled: true }),
      })
    ).json();
    const token = enabled.webhook.token as string;

    expect(token).toMatch(/^[\w-]{32}$/);

    const response = await callHook("hooked", token, { input: "ping" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      results: { Reply: "got ping" },
    });

    // A body without an "input" field is passed in as JSON text.
    expect((await (await callHook("hooked", token, { a: 1 })).json()).results.Reply).toBe('got {"a":1}');
  });

  it("answers 404 for a wrong or missing token, or an unknown workflow", async () => {
    expect(await statusOf(() => callHook("hooked", "wrong", { input: "x" }))).toBe(404);
    expect(await statusOf(() => callHook("hooked", null, { input: "x" }))).toBe(404);
    expect(await statusOf(() => callHook("nope", "x", {}))).toBe(404);
    expect(await statusOf(() => callHook("../bad", "x", {}))).toBe(404);
  });

  it("keeps the token when the workflow is saved from the editor, and drops it when turned off", async () => {
    const before = await (await call<Response>(one.GET, { params: { id: "hooked" } })).json();

    await call(one.PUT, {
      params: { id: "hooked" },
      request: json("PUT", {
        ...echoWorkflow,
        webhook: { token: "forged" },
      }),
    });

    const after = await (await call<Response>(one.GET, { params: { id: "hooked" } })).json();

    expect(after.webhook.token).toBe(before.webhook.token);

    await call(toggle.POST, {
      params: { id: "hooked" },
      request: json("POST", { enabled: false }),
    });
    expect(await statusOf(() => callHook("hooked", before.webhook.token, { input: "x" }))).toBe(404);
  });

  it("can't be turned on for an unsaved workflow", async () => {
    expect(
      await statusOf(() =>
        call(toggle.POST, {
          params: { id: "unsaved" },
          request: json("POST", { enabled: true }),
        }),
      ),
    ).toBe(404);
  });

  it("is exempt from the cross-site check", async () => {
    const resolve = vi.fn(async () => new Response("ok"));
    const response = await call<Response>(handle, {
      event: {
        url: new URL("/api/hooks/x", BASE),
        request: new Request(`${BASE}/api/hooks/x`, {
          method: "POST",
          headers: { origin: "https://zapier.example" },
        }),
      },
      resolve,
    });

    expect(response.status).toBe(200);
  });
});

describe("history of saved workflows", async () => {
  const runs = await import("../workflows/[id]/runs/+server");
  const oneRun = await import("../workflows/[id]/runs/[runId]/+server");

  it("records editor runs of saved workflows, not of unsaved ones", async () => {
    await call(one.PUT, {
      params: { id: "with-history" },
      request: json("PUT", workflow),
    });
    const response = await call<Response>(run.POST, {
      request: json("POST", {
        workflow: { ...workflow, id: "with-history" },
        input: "hi",
      }),
    });
    const runId = JSON.parse((await response.text()).split("\n")[0]).runId;

    const list = await (await call<Response>(runs.GET, { params: { id: "with-history" } })).json();

    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: runId,
      ok: true,
      trigger: "editor",
    });

    const record = await (await call<Response>(oneRun.GET, { params: { id: "with-history", runId } })).json();

    expect(record.nodes.t).toEqual({
      status: "success",
      input: "",
      output: "hi",
    });

    await (
      await call<Response>(run.POST, { request: json("POST", { workflow: { ...workflow, id: "never-saved" } }) })
    ).text();
    expect(await (await call<Response>(runs.GET, { params: { id: "never-saved" } })).json()).toEqual([]);
  });

  it("deletes the history with the workflow", async () => {
    await call(one.DELETE, { params: { id: "with-history" } });
    expect(await (await call<Response>(runs.GET, { params: { id: "with-history" } })).json()).toEqual([]);
  });

  it("answers 404 for unknown runs and 400 for bad ids", async () => {
    expect(await statusOf(() => call(oneRun.GET, { params: { id: "with-history", runId: "nope" } }))).toBe(404);
    expect(await statusOf(() => call(runs.GET, { params: { id: "../x" } }))).toBe(400);
  });
});

describe("/api/approvals", async () => {
  const listRoute = await import("../approvals/+server");
  const decideRoute = await import("../approvals/[id]/+server");
  const { waitForApproval } = await import("#lib/server/approvals.ts");

  it("lists waiting approvals and records a decision", async () => {
    let id = "";
    const waiting = waitForApproval({
      details: { workflowId: "w", workflowName: "W", nodeId: "a", nodeLabel: "A", message: "Go?" },
      timeoutMinutes: 60,
      signal: new AbortController().signal,
      onWaiting: (waitingId) => (id = waitingId),
    });

    const listed = await (await call<Response>(listRoute.GET, {})).json();

    expect(listed).toEqual([
      expect.objectContaining({
        id,
        message: "Go?",
      }),
    ]);

    const response = await call<Response>(decideRoute.POST, {
      params: { id },
      request: json("POST", { approved: false }),
    });

    expect(response.status).toBe(200);
    await expect(waiting).resolves.toEqual({
      approved: false,
      note: "",
    });
  });

  it("answers 404 for approvals that aren't waiting and 400 for bad bodies", async () => {
    expect(
      await statusOf(() =>
        call(decideRoute.POST, {
          params: { id: "nope" },
          request: json("POST", { approved: true }),
        }),
      ),
    ).toBe(404);
    expect(
      await statusOf(() =>
        call(decideRoute.POST, {
          params: { id: "x" },
          request: json("POST", { approved: "yes" }),
        }),
      ),
    ).toBe(400);
  });
});
