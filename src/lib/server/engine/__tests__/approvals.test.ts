import {
  decide,
  listApprovals,
  waitForApproval,
} from "#lib/server/engine/approvals.ts";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import {
  edge,
  node,
  recorder,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const details = { workflowId: "wf", workflowName: "Flow", nodeId: "a", nodeLabel: "Check", message: "OK?" };

afterEach(() => vi.useRealTimers());

describe("waitForApproval", () => {
  it("lists the approval and resolves with the decision and note", async () => {
    let id = "";
    const waiting = waitForApproval({
      details,
      timeoutMinutes: 60,
      signal: new AbortController().signal,
      onWaiting: (waitingId) => (id = waitingId),
    });

    expect(listApprovals()).toEqual([
      expect.objectContaining({
        id,
        message: "OK?",
        workflowName: "Flow",
      }),
    ]);
    expect(decide(id, true, "  looks good ")).toBe(true);
    await expect(waiting).resolves.toEqual({
      approved: true,
      note: "looks good",
    });
    expect(listApprovals()).toEqual([]);
    expect(decide(id, false)).toBe(false);
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    const waiting = waitForApproval({
      details,
      timeoutMinutes: 2,
      signal: new AbortController().signal,
    });
    const outcome = expect(waiting).rejects.toThrow("No one approved or rejected within 2 minutes.");

    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await outcome;
    expect(listApprovals()).toEqual([]);
  });

  it("stops waiting when the run is cancelled", async () => {
    const controller = new AbortController();
    const waiting = waitForApproval({
      details,
      timeoutMinutes: 60,
      signal: controller.signal,
    });

    controller.abort();
    await expect(waiting).rejects.toThrow("Run cancelled.");
    expect(listApprovals()).toEqual([]);
  });
});

describe("Approval node", () => {
  const workflow = () =>
    makeWorkflow(
      [
        node("t", "trigger"),
        node("a", "approval", { message: "Send {{input}}?" }),
        node("yes", "output"),
        node("no", "output"),
      ],
      [
        edge("t", "a"),
        { ...edge("a", "yes"), sourceHandle: "approved" },
        { ...edge("a", "no"), sourceHandle: "rejected" },
      ],
    );

  it.each([
    [true, "yes", "no"],
    [false, "no", "yes"],
  ])("approved=%s continues down %s and skips %s", async (approved, taken, skipped) => {
    const recorded = recorder();
    const done = runWorkflow({
      workflow: workflow(),
      triggerInput: "the report",
      report: recorded.emit,
      signal: new AbortController().signal,
    });

    await vi.waitFor(() => expect(recorded.events.some((event) => event.type === "node-waiting")).toBe(true));

    const waiting = recorded.events.find((event) => event.type === "node-waiting") as {
      approvalId: string;
      message: string;
    };

    expect(waiting.message).toBe("Send the report?");
    decide(waiting.approvalId, approved, "note");
    await done;
    expect(recorded.statusOf(taken)).toBe("node-end");
    expect(recorded.statusOf(skipped)).toBe("node-skip");
    expect(recorded.end().ok).toBe(true);
  });
});
