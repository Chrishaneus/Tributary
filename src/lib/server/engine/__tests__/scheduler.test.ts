import { describeSchedule } from "#lib/common/runs/schedule.ts";
import {
  nextScheduledRun,
  runScheduled,
  runScheduleNow,
  stopSchedule,
  syncSchedule,
} from "#lib/server/engine/scheduler.ts";
import { listRuns } from "#lib/server/storage/runs.ts";
import { deleteWorkflow, saveWorkflow } from "#lib/server/storage/workflows.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import {
  edge,
  node,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

const scheduled = (
  enabled: boolean,
  cron = "0 9 * * *",
) => ({
  ...makeWorkflow(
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
    expect(parseWorkflow(scheduled(false, "nope")).schedule).toEqual({
      enabled: false,
      cron: "nope",
      input: "daily",
    });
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
    expect(runs[0]).toMatchObject({
      trigger: "schedule",
      ok: true,
    });
    stopSchedule("wf-sched");
  });

  it("does nothing once the saved schedule is turned off", async () => {
    await saveWorkflow(scheduled(false));
    await runScheduled("wf-sched");
    expect(await listRuns("wf-sched")).toHaveLength(1);
  });
});

describe("scheduled runs under way", () => {
  /** A scheduled workflow that waits, so a run is still going when the test acts. */
  const waiting = (id: string) => ({
    ...makeWorkflow(
      [node("t", "trigger"), node("w", "wait", { seconds: 30 }), node("o", "output")],
      [edge("t", "w"), edge("w", "o")],
    ),
    id,
    schedule: { enabled: true, cron: "0 9 * * *", input: "" },
  });

  const soon = () => new Promise((resolve) => setTimeout(resolve, 100));

  it("stops when the schedule changes, and the stopped run is in history", async () => {
    await saveWorkflow(waiting("wf-stop"));
    syncSchedule(waiting("wf-stop"));

    const run = runScheduleNow("wf-stop");

    await soon();

    const started = Date.now();

    syncSchedule({
      ...waiting("wf-stop"),
      schedule: { enabled: false, cron: "0 9 * * *", input: "" },
    });
    await run;
    expect(Date.now() - started).toBeLessThan(5000);
    expect((await listRuns("wf-stop"))[0]).toMatchObject({
      trigger: "schedule",
      ok: false,
    });
  });

  it("goes on when the workflow is saved with the same schedule", async () => {
    const saved = waiting("wf-resaved");

    await saveWorkflow(saved);
    syncSchedule(saved);

    const run = runScheduleNow("wf-resaved");

    await soon();
    syncSchedule({
      ...saved,
      name: "Another name",
      schedule: { ...saved.schedule },
    });

    const isOver = await Promise.race([run.then(() => true), soon().then(() => false)]);

    expect(isOver).toBe(false);
    stopSchedule("wf-resaved");
    await run;
  });

  it("stops when the workflow is deleted, and records nothing for it", async () => {
    await saveWorkflow(waiting("wf-gone"));
    syncSchedule(waiting("wf-gone"));

    const run = runScheduleNow("wf-gone");

    await soon();
    await deleteWorkflow("wf-gone");
    stopSchedule("wf-gone");
    await run;
    expect(await listRuns("wf-gone")).toEqual([]);
  });

  it("stops at SCHEDULED_RUN_TIMEOUT_MINUTES", async () => {
    process.env.SCHEDULED_RUN_TIMEOUT_MINUTES = "0.002";
    try {
      await saveWorkflow(waiting("wf-slow"));
      await runScheduled("wf-slow");
      expect((await listRuns("wf-slow"))[0]).toMatchObject({
        ok: false,
        error: expect.stringContaining("longer than its limit of 0.002 minutes"),
      });
    } finally {
      delete process.env.SCHEDULED_RUN_TIMEOUT_MINUTES;
    }
  });

  it("logs a run that can't start, instead of failing without a word", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      syncSchedule(waiting("wf-broken"));

      // The saved file is broken: a node kind that doesn't exist.
      await writeFile(
        path.join(process.env.WORKFLOWS_DIR!, "wf-broken.json"),
        JSON.stringify({
          ...waiting("wf-broken"),
          nodes: [{ id: "x", data: { kind: "nope", config: {} } }],
        }),
      );
      await runScheduleNow("wf-broken");
      expect(error).toHaveBeenCalledWith('Scheduled run of "Test" failed:', expect.stringContaining("kind"));
    } finally {
      stopSchedule("wf-broken");
      error.mockRestore();
    }
  });
});
