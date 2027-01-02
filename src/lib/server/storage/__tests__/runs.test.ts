import {
  closeHistoryDb,
  historyDb,
  JSON_BACKUP,
} from "#lib/server/storage/history-db.ts";
import { markInterruptedRuns } from "#lib/server/storage/interrupted-runs.ts";
import {
  createRunRecorder,
  deleteRuns,
  getRun,
  keepPerWorkflow,
  listRuns,
  MAX_RUNS_PER_WORKFLOW,
} from "#lib/server/storage/runs.ts";
import { newFolder } from "#lib/testing/test-folder.ts";
import { node, makeWorkflow } from "#lib/testing/workflow-builders.ts";
import {
  mkdir,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  afterAll,
  describe,
  expect,
  it,
} from "vitest";

afterAll(async () => {
  closeHistoryDb();
});

const workflow = { ...makeWorkflow([node("t", "trigger"), node("o", "output")], []), id: "wf-runs" };

async function recordRun(
  ok: boolean,
  startedAt?: string,
) {
  const recorder = createRunRecorder(workflow, "in", "editor");
  if (startedAt) {
    recorder.record.startedAt = startedAt;
  }

  recorder.observe({
    type: "node-start",
    nodeId: "t",
  });
  recorder.observe({
    type: "node-end",
    nodeId: "t",
    output: "in",
  });
  recorder.observe({
    type: "node-skip",
    nodeId: "o",
  });
  recorder.observe({
    type: "run-end",
    ok,
    outputs: { o: "x".repeat(60_000) },
    ...(ok ? {} : { error: "boom" }),
  });
  await recorder.save();

  return recorder.record;
}

describe("run history", () => {
  it("records node results and outputs, and cuts very long outputs", async () => {
    const record = await recordRun(true);
    const stored = await getRun("wf-runs", record.id);

    expect(stored?.nodes).toEqual({
      t: { status: "success", output: "in" },
      o: { status: "skipped" },
    });
    expect(stored?.outputs.o.length).toBeLessThan(51_000);
    expect(stored?.outputs.o).toMatch(/\(cut for history\)$/);
    expect(stored?.finishedAt).toBeDefined();
  });

  it("records the branch each node took, including an error branch", async () => {
    const recorder = createRunRecorder(workflow, "in", "editor");

    recorder.observe({
      type: "node-end",
      nodeId: "if",
      output: "x",
      branch: "false",
    });
    recorder.observe({
      type: "node-end",
      nodeId: "plain",
      output: "x",
    });
    recorder.observe({
      type: "node-error",
      nodeId: "c",
      error: "overloaded",
      handled: true,
    });
    recorder.observe({
      type: "node-error",
      nodeId: "d",
      error: "broken",
    });
    recorder.observe({
      type: "node-error",
      nodeId: "e",
      error: "timed out",
      handled: true,
      wentOn: true,
    });
    expect(recorder.record.nodes.e).toMatchObject({
      status: "error",
      error: "timed out",
      wentOn: true,
    });
    expect(recorder.record.nodes.e).not.toHaveProperty("branch");
    expect(recorder.record.nodes.if.branch).toBe("false");
    expect(recorder.record.nodes.plain).not.toHaveProperty("branch");
    expect(recorder.record.nodes.c.branch).toBe("error");
    expect(recorder.record.nodes.d).not.toHaveProperty("branch");
  });

  it("records each tool call, and keeps them when the node finishes or fails", () => {
    const recorder = createRunRecorder(workflow, "in", "editor");
    const call = (
      name: string,
      ok: boolean,
    ) => ({ name, ok, input: "{}", result: ok ? "done" : "nope" });

    recorder.observe({
      type: "node-start",
      nodeId: "agent",
      input: "task",
    });
    recorder.observe({
      type: "node-tool-call",
      nodeId: "agent",
      call: call("a", true),
    });
    recorder.observe({
      type: "node-tool-call",
      nodeId: "agent",
      call: call("b", false),
    });
    recorder.observe({
      type: "node-error",
      nodeId: "agent",
      error: "gave up",
    });
    recorder.observe({
      type: "node-start",
      nodeId: "mcp",
    });
    recorder.observe({
      type: "node-tool-call",
      nodeId: "mcp",
      call: call("c", true),
    });
    recorder.observe({
      type: "node-end",
      nodeId: "mcp",
      output: "done",
    });
    recorder.observe({
      type: "node-end",
      nodeId: "plain",
      output: "x",
    });
    expect(recorder.record.nodes.agent).toMatchObject({
      status: "error",
      toolCalls: [call("a", true), call("b", false)],
    });
    expect(recorder.record.nodes.mcp).toMatchObject({
      status: "success",
      toolCalls: [call("c", true)],
    });
    expect(recorder.record.nodes.plain).not.toHaveProperty("toolCalls");
  });

  it("lists runs newest first without node details", async () => {
    const older = await recordRun(false, "2026-01-01T00:00:00.000Z");
    const list = await listRuns("wf-runs");

    expect(list.at(-1)).toMatchObject({
      id: older.id,
      ok: false,
      error: "boom",
      trigger: "editor",
    });
    expect(list[0]).not.toHaveProperty("nodes");
    expect(list[0]).not.toHaveProperty("input");
  });

  it("keeps only the newest runs: RUNS_KEEP_PER_WORKFLOW, or 200", async () => {
    expect(keepPerWorkflow()).toBe(MAX_RUNS_PER_WORKFLOW);
    process.env.RUNS_KEEP_PER_WORKFLOW = "5";

    try {
      for (let i = 0; i < 8; i++) {
        await recordRun(true, new Date(Date.UTC(2026, 5, 1, 0, 0, i)).toISOString());
      }

      const list = await listRuns("wf-runs");

      expect(list).toHaveLength(5);

      const times = list.map((run) => run.startedAt);

      expect(times).toContain("2026-06-01T00:00:07.000Z");
      expect(times).not.toContain("2026-06-01T00:00:00.000Z");
    } finally {
      delete process.env.RUNS_KEEP_PER_WORKFLOW;
    }
  });

  it("keeps a run that just ended, also when many started after it", async () => {
    process.env.RUNS_KEEP_PER_WORKFLOW = "3";

    try {
      for (let i = 0; i < 4; i++) {
        await recordRun(true);
      }

      const { id } = await recordRun(true, "2026-02-01T00:00:00.000Z");

      expect((await listRuns("wf-runs")).map((run) => run.id)).toContain(id);
    } finally {
      delete process.env.RUNS_KEEP_PER_WORKFLOW;
    }
  });

  it("lists the steps a run went on without, also in a history from before they were kept", async () => {
    const db = historyDb();

    // As the first version left it.
    db.exec(
      "ALTER TABLE runs DROP COLUMN failed_steps; ALTER TABLE runs DROP COLUMN process_id; PRAGMA user_version = 1;",
    );
    closeHistoryDb();

    const [before] = await listRuns("wf-runs");
    const recorder = createRunRecorder(
      {
        ...workflow,
        id: "wf-partial",
      },
      "in",
      "editor",
    );

    expect(before).not.toHaveProperty("failedSteps");
    recorder.observe({
      type: "node-error",
      nodeId: "t",
      error: "declined",
      handled: true,
      wentOn: true,
    });
    recorder.observe({
      type: "node-end",
      nodeId: "o",
      output: "[]",
      meta: { items: 4, failedItems: 1 },
    });
    recorder.observe({
      type: "run-end",
      ok: true,
      outputs: {},
    });
    await recorder.save();

    const [{ failedSteps }] = await listRuns("wf-partial");
    const [first, second] = workflow.nodes.map((node) => node.data.label);

    expect(failedSteps).toEqual([first, `${second} (1 of 4 items)`]);
  });

  it("keeps the history when the database is opened again", async () => {
    const before = await listRuns("wf-runs");

    closeHistoryDb();
    expect(await listRuns("wf-runs")).toEqual(before);
  });

  it("returns nothing for unknown runs and bad ids, and deletes a workflow's history", async () => {
    expect(await getRun("wf-runs", "nope")).toBeNull();
    expect(await getRun("wf-runs", "../x")).toBeNull();
    await expect(listRuns("../etc")).rejects.toThrow(/Invalid/);
    await deleteRuns("wf-runs");
    expect(await listRuns("wf-runs")).toEqual([]);
  });
});

describe("runs cut off by a crash", () => {
  /** A run whose first step ended and whose second was running, in the given process. */
  function unfinished(processId: number) {
    const recorder = createRunRecorder(
      {
        ...workflow,
        id: "wf-cut",
      },
      "in",
      "schedule",
    );

    recorder.start();
    recorder.observe({
      type: "node-start",
      nodeId: "o",
    });
    recorder.observe({
      type: "node-end",
      nodeId: "t",
      output: "posted",
    });
    historyDb().prepare("UPDATE runs SET process_id = ? WHERE id = ?").run(processId, recorder.record.id);

    return recorder;
  }

  it("are in the history while they run, and marked as cut off when the app starts again", async () => {
    const { record } = unfinished(process.pid);

    expect((await listRuns("wf-cut"))[0]).not.toHaveProperty("ok");
    markInterruptedRuns();

    expect(await getRun("wf-cut", record.id)).toMatchObject({
      ok: false,
      error: "The app stopped during this run.",
      nodes: {
        t: { status: "success", output: "posted" },
        o: { status: "error", error: "The app stopped during this run." },
      },
    });
  });

  it("leaves a run of another process that's still there, and keeps its end", async () => {
    const recorder = unfinished(process.ppid);

    markInterruptedRuns();
    expect((await getRun("wf-cut", recorder.record.id))?.ok).toBeUndefined();

    recorder.observe({
      type: "run-end",
      ok: true,
      outputs: {},
    });
    await recorder.save();
    expect((await getRun("wf-cut", recorder.record.id))?.ok).toBe(true);
  });

  it("doesn't bring back a run whose history was deleted", async () => {
    const recorder = unfinished(process.pid);

    await deleteRuns("wf-cut");
    recorder.observe({
      type: "node-end",
      nodeId: "o",
      output: "late",
    });
    expect(await listRuns("wf-cut")).toEqual([]);
  });
});

describe("history kept the old way", () => {
  it("is moved into the database the first time it opens, and the old files kept aside", async () => {
    closeHistoryDb();
    const folder = newFolder();
    const saved = process.env.RUNS_DIR;

    process.env.RUNS_DIR = folder;

    try {
      await mkdir(path.join(folder, "old-wf"));
      const record = (
        id: string,
        startedAt: string,
        ok: boolean,
      ) => ({
        id,
        workflowId: "old-wf",
        workflowName: "Old workflow",
        trigger: "schedule",
        startedAt,
        finishedAt: startedAt,
        input: "in",
        ok,
        outputs: { Result: `out ${id}` },
        nodes: { t: { status: "success", output: "in" } },
      });

      for (const [id, at, ok] of [
        ["r1", "2026-03-01T09:00:00.000Z", true],
        ["r2", "2026-03-02T09:00:00.000Z", false],
      ] as const) {
        await writeFile(
          path.join(folder, "old-wf", `${at.replace(/[:.]/g, "-")}_${id}.json`),
          JSON.stringify(record(id, at, ok)),
        );
      }

      await writeFile(path.join(folder, "old-wf", "broken_x.json"), "{not json");

      expect((await listRuns("old-wf")).map((run) => [run.id, run.ok, run.trigger])).toEqual([
        ["r2", false, "schedule"],
        ["r1", true, "schedule"],
      ]);
      expect((await getRun("old-wf", "r1"))?.outputs).toEqual({ Result: "out r1" });
      expect((await readdir(folder)).sort()).toEqual([
        JSON_BACKUP,
        "history.sqlite",
        "history.sqlite-shm",
        "history.sqlite-wal",
      ]);
      expect((await readdir(path.join(folder, JSON_BACKUP, "old-wf"))).sort()).toHaveLength(3);
    } finally {
      closeHistoryDb();
      process.env.RUNS_DIR = saved;
    }
  });
});
