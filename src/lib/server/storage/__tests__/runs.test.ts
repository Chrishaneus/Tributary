import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRunRecorder, deleteRuns, getRun, listRuns, MAX_RUNS_PER_WORKFLOW } from "#lib/server/storage/runs.ts";
import { node, workflow } from "#lib/testing/workflow-builders.ts";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "runs-"));
  process.env.RUNS_DIR = tmp;
});
afterAll(async () => {
  delete process.env.RUNS_DIR;
  await rm(tmp, { recursive: true, force: true });
});

const wf = { ...workflow([node("t", "trigger"), node("o", "output")], []), id: "wf-runs" };

async function recordRun(ok: boolean, startedAt?: string) {
  const recorder = createRunRecorder(wf, "in", "editor");
  if (startedAt) recorder.record.startedAt = startedAt;
  recorder.observe({ type: "node-start", nodeId: "t" });
  recorder.observe({ type: "node-end", nodeId: "t", output: "in" });
  recorder.observe({ type: "node-skip", nodeId: "o" });
  recorder.observe({ type: "run-end", ok, outputs: { o: "x".repeat(60_000) }, ...(ok ? {} : { error: "boom" }) });
  await recorder.save();
  return recorder.record;
}

describe("run history", () => {
  it("records node results and outputs, and cuts very long outputs", async () => {
    const record = await recordRun(true);
    const stored = await getRun("wf-runs", record.id);
    expect(stored?.nodes).toEqual({ t: { status: "success", output: "in" }, o: { status: "skipped" } });
    expect(stored?.outputs.o.length).toBeLessThan(51_000);
    expect(stored?.outputs.o).toMatch(/\(cut for history\)$/);
    expect(stored?.finishedAt).toBeDefined();
  });

  it("records the branch each node took, including an error branch", async () => {
    const recorder = createRunRecorder(wf, "in", "editor");
    recorder.observe({ type: "node-end", nodeId: "if", output: "x", branch: "false" });
    recorder.observe({ type: "node-end", nodeId: "plain", output: "x" });
    recorder.observe({ type: "node-error", nodeId: "c", error: "overloaded", handled: true });
    recorder.observe({ type: "node-error", nodeId: "d", error: "broken" });
    expect(recorder.record.nodes.if.branch).toBe("false");
    expect(recorder.record.nodes.plain).not.toHaveProperty("branch");
    expect(recorder.record.nodes.c.branch).toBe("error");
    expect(recorder.record.nodes.d).not.toHaveProperty("branch");
  });

  it("records each tool call, and keeps them when the node finishes or fails", () => {
    const recorder = createRunRecorder(wf, "in", "editor");
    const call = (name: string, ok: boolean) => ({ name, ok, input: "{}", result: ok ? "done" : "nope" });
    recorder.observe({ type: "node-start", nodeId: "agent", input: "task" });
    recorder.observe({ type: "node-tool-call", nodeId: "agent", call: call("a", true) });
    recorder.observe({ type: "node-tool-call", nodeId: "agent", call: call("b", false) });
    recorder.observe({ type: "node-error", nodeId: "agent", error: "gave up" });
    recorder.observe({ type: "node-start", nodeId: "mcp" });
    recorder.observe({ type: "node-tool-call", nodeId: "mcp", call: call("c", true) });
    recorder.observe({ type: "node-end", nodeId: "mcp", output: "done" });
    recorder.observe({ type: "node-end", nodeId: "plain", output: "x" });
    expect(recorder.record.nodes.agent).toMatchObject({
      status: "error",
      toolCalls: [call("a", true), call("b", false)],
    });
    expect(recorder.record.nodes.mcp).toMatchObject({ status: "success", toolCalls: [call("c", true)] });
    expect(recorder.record.nodes.plain).not.toHaveProperty("toolCalls");
  });

  it("lists runs newest first without node details", async () => {
    const older = await recordRun(false, "2026-01-01T00:00:00.000Z");
    const list = await listRuns("wf-runs");
    expect(list.at(-1)).toMatchObject({ id: older.id, ok: false, error: "boom", trigger: "editor" });
    expect(list[0]).not.toHaveProperty("nodes");
    expect(list[0]).not.toHaveProperty("input");
  });

  it(`keeps only the last ${MAX_RUNS_PER_WORKFLOW} runs`, async () => {
    for (let i = 0; i < MAX_RUNS_PER_WORKFLOW + 3; i++) {
      await recordRun(true, new Date(Date.UTC(2026, 5, 1, 0, 0, i)).toISOString());
    }
    expect(await readdir(path.join(tmp, "wf-runs"))).toHaveLength(MAX_RUNS_PER_WORKFLOW);
  });

  it("skips damaged records when listing", async () => {
    await writeFile(path.join(tmp, "wf-runs", "9999-broken_x.json"), "{not json");
    await expect(listRuns("wf-runs")).resolves.toBeInstanceOf(Array);
  });

  it("returns nothing for unknown runs and bad ids, and deletes a workflow's history", async () => {
    expect(await getRun("wf-runs", "nope")).toBeNull();
    expect(await getRun("wf-runs", "../x")).toBeNull();
    await expect(listRuns("../etc")).rejects.toThrow(/Invalid/);
    await deleteRuns("wf-runs");
    expect(await listRuns("wf-runs")).toEqual([]);
  });
});
