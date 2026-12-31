import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runAndRecord } from "#lib/server/engine/run-and-record.ts";
import { closeApp } from "#lib/server/shutdown.ts";
import * as historyDb from "#lib/server/storage/history-db.ts";
import { listRuns } from "#lib/server/storage/runs.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import { edge, makeWorkflow, node } from "#lib/testing/workflow-builders.ts";

let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "record-"));
  process.env.WORKFLOWS_DIR = path.join(folder, "workflows");
  process.env.RUNS_DIR = path.join(folder, "runs");
});

afterAll(async () => {
  historyDb.closeHistoryDb();
  delete process.env.WORKFLOWS_DIR;
  delete process.env.RUNS_DIR;
  await rm(folder, {
    recursive: true,
    force: true,
  });
});

const signal = () => new AbortController().signal;

const workflow = (
  id: string,
  seconds = 0,
) => ({
  ...makeWorkflow(
    [node("t", "trigger"), node("w", "wait", { seconds }), node("o", "output")],
    [edge("t", "w"), edge("w", "o")],
  ),
  id,
});

describe("runAndRecord", () => {
  it("returns the run's results and adds it to the history", async () => {
    const saved = await saveWorkflow(workflow("wf-kept"));
    const summary = await runAndRecord({
      workflow: saved,
      input: "hi",
      trigger: "webhook",
      signal: signal(),
    });

    expect(summary.ok).toBe(true);
    expect(await listRuns("wf-kept")).toMatchObject([{ trigger: "webhook", ok: true }]);
  });

  it("still returns the results when the history can't be written, and logs why", async () => {
    const saved = await saveWorkflow(workflow("wf-unkept"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const insert = vi.spyOn(historyDb.historyDb(), "prepare").mockImplementation(() => {
      throw new Error("disk full");
    });

    try {
      const summary = await runAndRecord({
        workflow: saved,
        input: "",
        trigger: "schedule",
        signal: signal(),
      });

      expect(summary.ok).toBe(true);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("Couldn't save the run"), expect.any(Error));
    } finally {
      insert.mockRestore();
      error.mockRestore();
    }
  });
});

describe("closeApp", () => {
  it("waits for a stopped run to reach its history", async () => {
    const saved = await saveWorkflow(workflow("wf-stopped", 30));
    const controller = new AbortController();
    const run = runAndRecord({
      workflow: saved,
      input: "",
      trigger: "webhook",
      signal: controller.signal,
    });

    setTimeout(() => controller.abort(), 50);

    await closeApp();
    expect(await listRuns("wf-stopped")).toMatchObject([{ ok: false }]);
    await run;
  });
});
