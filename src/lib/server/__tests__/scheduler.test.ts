import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeSchedule } from "#lib/common/schedule.ts";
import { listRuns } from "#lib/server/storage/runs.ts";
import { nextScheduledRun, runScheduled, stopSchedule, syncSchedule } from "#lib/server/scheduler.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import { edge, node, workflow } from "#lib/testing/workflow-builders.ts";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "sched-"));
  process.env.WORKFLOWS_DIR = path.join(tmp, "workflows");
  process.env.RUNS_DIR = path.join(tmp, "runs");
});
afterAll(async () => {
  delete process.env.WORKFLOWS_DIR;
  delete process.env.RUNS_DIR;
  await rm(tmp, { recursive: true, force: true });
});

const scheduled = (enabled: boolean, cron = "0 9 * * *") => ({
  ...workflow(
    [node("t", "trigger"), node("tpl", "template", { template: "scheduled: {{input}}" }), node("o", "output")],
    [edge("t", "tpl"), edge("tpl", "o")],
  ),
  id: "wf-sched",
  schedule: { enabled, cron, input: "daily" },
});

describe("describeSchedule", () => {
  it("lists the next runs of a valid pattern", () => {
    const result = describeSchedule("*/15 * * * *", 2);
    expect("next" in result && result.next).toHaveLength(2);
  });

  it("explains an invalid pattern", () => {
    expect(describeSchedule("every day")).toMatchObject({ error: expect.stringMatching(/isn't a valid cron pattern/) });
  });
});

describe("schedule schema", () => {
  it("rejects an invalid pattern only when the schedule is on", () => {
    expect(() => parseWorkflow(scheduled(true, "nope"))).toThrow(SchemaError);
    expect(parseWorkflow(scheduled(false, "nope")).schedule).toEqual({ enabled: false, cron: "nope", input: "daily" });
  });
});

describe("scheduler", () => {
  it("starts and stops a workflow's job", () => {
    syncSchedule(scheduled(true));
    expect(nextScheduledRun("wf-sched")).toBeInstanceOf(Date);
    syncSchedule(scheduled(false));
    expect(nextScheduledRun("wf-sched")).toBeNull();
    syncSchedule(scheduled(true));
    stopSchedule("wf-sched");
    expect(nextScheduledRun("wf-sched")).toBeNull();
  });

  it("runs the saved workflow with the schedule's input and records it in history", async () => {
    await saveWorkflow(scheduled(true));
    await runScheduled("wf-sched");
    const runs = await listRuns("wf-sched");
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ trigger: "schedule", ok: true });
    stopSchedule("wf-sched");
  });

  it("does nothing once the saved schedule is turned off", async () => {
    await saveWorkflow(scheduled(false));
    await runScheduled("wf-sched");
    expect(await listRuns("wf-sched")).toHaveLength(1);
  });
});
