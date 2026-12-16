import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isHttpError } from "@sveltejs/kit";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handle } from "../../../hooks.server";
import * as one from "../workflows/[id]/+server";
import * as list from "../workflows/+server";
import * as run from "../run/+server";

vi.mock("#lib/server/claude.ts", () => ({
  runClaude: vi.fn(),
  listModels: vi.fn(),
  describeClaudeError: (err: unknown) => String(err),
}));

const BASE = "http://localhost:3000";
let tmp: string;

beforeAll(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "workflows-"));
  process.env.WORKFLOWS_DIR = tmp;
});
afterAll(async () => {
  delete process.env.WORKFLOWS_DIR;
  await rm(tmp, { recursive: true, force: true });
});

const json = (method: string, body: unknown, contentType = "application/json") =>
  new Request(`${BASE}/api/x`, { method, headers: { "content-type": contentType }, body: JSON.stringify(body) });

// Endpoints are called directly with the parts of the SvelteKit event they use.
const call = <T>(handler: unknown, event: Record<string, unknown>) =>
  (handler as (e: unknown) => Promise<T>)(event);

/** Returns the HTTP status an endpoint answers with, whether it returns or throws. */
async function statusOf(fn: () => Promise<Response>): Promise<number> {
  try {
    return (await fn()).status;
  } catch (err) {
    if (isHttpError(err)) return err.status;
    throw err;
  }
}

const wf = {
  id: "ignored",
  name: "Saved",
  description: "",
  nodes: [{ id: "t", type: "workflow", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "T", config: { sampleInput: "s" } } }],
  edges: [],
};

describe("/api/workflows", () => {
  it("saves, lists, reads and deletes a workflow", async () => {
    const saved = await call<Response>(one.PUT, { params: { id: "wf-1" }, request: json("PUT", wf) });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ id: "wf-1", name: "Saved" });

    const listed = await (await call<Response>(list.GET, {})).json();
    expect(listed.map((w: { id: string }) => w.id)).toEqual(["wf-1"]);

    const read = await call<Response>(one.GET, { params: { id: "wf-1" } });
    expect((await read.json()).name).toBe("Saved");

    expect((await call<Response>(one.DELETE, { params: { id: "wf-1" } })).status).toBe(204);
    expect(await statusOf(() => call(one.GET, { params: { id: "wf-1" } }))).toBe(404);
  });

  it("rejects ids that could escape the folder", async () => {
    expect(await statusOf(() => call(one.GET, { params: { id: "../etc" } }))).toBe(400);
    expect(await statusOf(() => call(one.PUT, { params: { id: "a/b" }, request: json("PUT", wf) }))).toBe(400);
  });

  it("rejects bodies that aren't JSON or aren't workflows", async () => {
    expect(await statusOf(() => call(one.PUT, { params: { id: "x" }, request: json("PUT", wf, "text/plain") }))).toBe(415);
    expect(await statusOf(() => call(one.PUT, { params: { id: "x" }, request: json("PUT", { name: "no nodes" }) }))).toBe(400);
  });
});

describe("/api/run", () => {
  it("streams run events as newline-delimited JSON", async () => {
    const res = await call<Response>(run.POST, { request: json("POST", { workflow: wf, input: "hello" }) });
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const events = (await res.text()).trim().split("\n").map((line) => JSON.parse(line));
    expect(events[0].type).toBe("run-start");
    expect(events.at(-1)).toMatchObject({ type: "run-end", ok: true });
    expect(events).toContainEqual({ type: "node-end", nodeId: "t", output: "hello" });
  });

  it("rejects a missing workflow", async () => {
    expect(await statusOf(() => call(run.POST, { request: json("POST", { input: "x" }) }))).toBe(400);
  });
});

describe("hooks.server handle", () => {
  const resolve = vi.fn(async () => new Response("ok"));
  const event = (method: string, pathname: string, origin?: string) => ({
    url: new URL(pathname, BASE),
    request: new Request(BASE + pathname, { method, headers: origin ? { origin } : {} }),
  });
  const handleRequest = (e: ReturnType<typeof event>) => call<Response>(handle, { event: e, resolve });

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
    const bad = { ...wf, nodes: [{ id: "t", data: { kind: "trigger", config: { sampleInput: 5 } } }] };
    try {
      await call(one.PUT, { params: { id: "x" }, request: json("PUT", bad) });
      expect.unreachable();
    } catch (err) {
      expect(isHttpError(err) && err.status).toBe(400);
      expect(isHttpError(err) && err.body.message).toMatch(/sampleInput must be a string/);
    }
    expect(await statusOf(() => call(run.POST, { request: json("POST", { workflow: bad }) }))).toBe(400);
    expect(await statusOf(() => call(run.POST, { request: json("POST", { workflow: wf, input: 3 }) }))).toBe(400);
  });
});

describe("/api/models", () => {
  it("falls back to the built-in list when the Models API can't be used", async () => {
    const { GET } = await import("../models/+server");
    const { listModels } = await import("#lib/server/claude.ts");
    vi.mocked(listModels).mockResolvedValueOnce({ models: [{ id: "m", label: "M" }], source: "builtin" });
    const res = await call<Response>(GET, {});
    expect(await res.json()).toEqual({ models: [{ id: "m", label: "M" }], source: "builtin" });
  });
});
