// Many runs at once (from the editor, the scheduler, or both) must each end up in the history whole,
// while the history is being read and the workflow saved at the same time.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { NodeKind, RunEvent, Workflow, WorkflowNode } from "#lib/common/types.ts";
import { runScheduled } from "#lib/server/scheduler.ts";
import { historyDb } from "#lib/server/storage/history-db.ts";
import { getRun, listRuns, MAX_RUNS_PER_WORKFLOW } from "#lib/server/storage/runs.ts";
import { getWorkflow, saveWorkflow } from "#lib/server/storage/workflows.ts";
import * as run from "../run/+server";

vi.mock("$app/env/private", () => ({
  ANTHROPIC_API_KEY: undefined,
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  APP_PASSWORD: undefined,
  NO_SCHEDULES: true,
  MCP_TOKEN: undefined,
  HTTP_BLOCK_PRIVATE: true,
  HTTP_ALLOWED_HOSTS: [],
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "concurrent-runs-"));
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

function node<K extends NodeKind>(
  id: string,
  kind: K,
  config: Record<string, unknown> = {},
): WorkflowNode {
  return {
    id,
    type: "workflow",
    position: { x: 0, y: 0 },
    data: { kind, label: id, config: { ...NODE_DEFAULTS[kind].config, ...config } },
  } as WorkflowNode;
}

/** Trigger → Claude (mocked, which takes a few milliseconds per word, so runs overlap) → Output. */
function makeWorkflow(id: string): Workflow {
  return {
    id,
    name: `Concurrent ${id}`,
    description: "",
    nodes: [
      node("trigger", "trigger"),
      node("claude", "claude", { prompt: "Echo {{input}} one two three four five six" }),
      node("out", "output"),
    ],
    edges: [
      { id: "t-c", source: "trigger", target: "claude" },
      { id: "c-o", source: "claude", target: "out" },
    ],
    schedule: { enabled: true, cron: "0 9 * * 1", input: "scheduled" },
  };
}

async function runFromEditor(
  workflow: Workflow,
  input: string,
): Promise<RunEvent[]> {
  const request = new Request("http://localhost:3000/api/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      workflow,
      input,
    }),
  });
  const response = await (run.POST as unknown as (event: unknown) => Promise<Response>)({ request });

  return (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RunEvent);
}

/** Reads the history and the workflow over and over until `done`, collecting any error. */
async function readWhile(
  workflowId: string,
  done: () => boolean,
): Promise<Error[]> {
  const errors: Error[] = [];
  while (!done()) {
    try {
      for (const summary of await listRuns(workflowId)) {
        await getRun(workflowId, summary.id);
      }

      await getWorkflow(workflowId);
    } catch (error) {
      errors.push(error as Error);
    }

    await new Promise((resolve) => setImmediate(resolve));
  }

  return errors;
}

/** The history database is whole, and every run of the workflow reads back in full. */
async function expectHistoryFilesWhole(workflowId: string) {
  const check = historyDb().prepare("PRAGMA integrity_check").get() as { integrity_check: string };

  expect(check.integrity_check).toBe("ok");

  for (const summary of await listRuns(workflowId)) {
    const run = await getRun(workflowId, summary.id);

    expect(run?.finishedAt, summary.id).toBeDefined();
    expect(run?.nodes, summary.id).toBeTypeOf("object");
  }
}

describe("concurrent runs", () => {
  it("records every run from the editor whole, while the history is read", async () => {
    const workflow = makeWorkflow("editor-runs");

    await saveWorkflow(workflow);

    const count = 30;
    let finished = false;
    const reading = readWhile(workflow.id, () => finished);
    const results = await Promise.all(Array.from({ length: count }, (_, i) => runFromEditor(workflow, `input-${i}`)));

    finished = true;

    expect(await reading).toEqual([]);
    for (const events of results) {
      expect(events.at(-1)).toMatchObject({
        type: "run-end",
        ok: true,
      });
    }

    const runs = await listRuns(workflow.id);

    expect(runs).toHaveLength(count);

    const inputs = await Promise.all(runs.map(async (run) => (await getRun(workflow.id, run.id))!.input));

    expect(inputs.sort()).toEqual(Array.from({ length: count }, (_, i) => `input-${i}`).sort());

    // Each record holds its own run's output, not another's.
    for (const run of runs) {
      const record = (await getRun(workflow.id, run.id))!;

      expect(record.ok).toBe(true);
      expect(record.outputs.out).toContain(`Echo ${record.input} one`);
      expect(record.nodes.claude.status).toBe("success");
    }

    await expectHistoryFilesWhole(workflow.id);
  });

  it(`keeps only the newest ${MAX_RUNS_PER_WORKFLOW} when more runs than that finish at once`, async () => {
    const workflow = makeWorkflow("many-runs");

    await saveWorkflow(workflow);
    await Promise.all(Array.from({ length: MAX_RUNS_PER_WORKFLOW + 15 }, (_, i) => runFromEditor(workflow, `n-${i}`)));
    expect(await listRuns(workflow.id)).toHaveLength(MAX_RUNS_PER_WORKFLOW);
    await expectHistoryFilesWhole(workflow.id);
  });

  it("records overlapping scheduled and editor runs, while the workflow is saved again and again", async () => {
    const workflow = makeWorkflow("scheduled-runs");

    await saveWorkflow(workflow);

    let finished = false;
    const reading = readWhile(workflow.id, () => finished);
    const saving = (async () => {
      for (let i = 0; !finished; i++) {
        await saveWorkflow({
          ...workflow,
          description: `edit ${i} `.repeat(i % 50),
        });
        await new Promise((resolve) => setImmediate(resolve));
      }
    })();

    await Promise.all([
      ...Array.from({ length: 10 }, () => runScheduled(workflow.id)),
      ...Array.from({ length: 10 }, (_, i) => runFromEditor(workflow, `editor-${i}`)),
    ]);
    finished = true;
    await saving;

    expect(await reading).toEqual([]);
    const runs = await listRuns(workflow.id);

    expect(runs).toHaveLength(20);
    expect(runs.filter((run) => run.trigger === "schedule")).toHaveLength(10);
    expect(runs.every((run) => run.ok)).toBe(true);
    expect((await getWorkflow(workflow.id))?.id).toBe(workflow.id);
    await expectHistoryFilesWhole(workflow.id);
  });
});
