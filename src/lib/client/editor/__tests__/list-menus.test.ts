import { describe, expect, it, vi } from "vitest";
import { draftMenu, runMenu, workflowMenu, type ListCommands } from "#lib/client/editor/menu/list-menus.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
import type { RunSummary, Workflow } from "#lib/common/types.ts";

const commands = (running = false): ListCommands => ({
  openWorkflow: vi.fn(),
  duplicateWorkflow: vi.fn(),
  exportWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  openDraft: vi.fn(),
  discardDraft: vi.fn(),
  showRun: vi.fn(),
  rerun: vi.fn(),
  copyRunInput: vi.fn(),
  copyText: vi.fn(),
  running: () => running,
});

const action = (entries: MenuEntry[], label: string) => {
  const entry = entries.find((e) => e.type === "action" && e.label === label);
  if (entry?.type !== "action") throw new Error(`no "${label}"`);
  return entry;
};

const workflow = { id: "wf-1", name: "Weekly report", description: "", nodes: [], edges: [] } as Workflow;
const run = { id: "run-1", workflowId: "wf-1", workflowName: "Weekly report", trigger: "manual", startedAt: "" };

describe("list menus", () => {
  it("opens, duplicates, exports and deletes a saved workflow", () => {
    const c = commands();
    const entries = workflowMenu(workflow, { isOpen: false, hasDraft: false }, c);
    for (const label of ["Open", "Duplicate", "Export…", "Delete…"]) action(entries, label).run();
    expect(c.openWorkflow).toHaveBeenCalledWith(workflow);
    expect(c.duplicateWorkflow).toHaveBeenCalledWith(workflow);
    expect(c.exportWorkflow).toHaveBeenCalledWith(workflow);
    expect(c.deleteWorkflow).toHaveBeenCalledWith(workflow);
    expect(action(entries, "Delete…").danger).toBe(true);
    action(entries, "Copy workflow ID").run();
    expect(c.copyText).toHaveBeenCalledWith("wf-1", "the id wf-1");

    expect(action(workflowMenu(workflow, { isOpen: true, hasDraft: false }, c), "Open").disabled).toBe("It's open");
    action(workflowMenu(workflow, { isOpen: false, hasDraft: true }, c), "Open (offers its draft)");
  });

  it("opens or discards a draft", () => {
    const c = commands();
    const draft = { workflow, savedAt: 0 };
    action(draftMenu(draft, c), "Open").run();
    action(draftMenu(draft, c), "Discard…").run();
    expect(c.openDraft).toHaveBeenCalledWith(draft);
    expect(c.discardDraft).toHaveBeenCalledWith(draft);
  });

  it("shows a run, runs again with its input, and copies its input, error and id", () => {
    const c = commands();
    const ok = runMenu({ ...run, ok: true } as RunSummary, c);
    action(ok, "Show on the canvas").run();
    action(ok, "Run again with its input").run();
    action(ok, "Copy its input").run();
    expect(c.showRun).toHaveBeenCalledWith("run-1");
    expect(c.rerun).toHaveBeenCalledWith("run-1");
    expect(c.copyRunInput).toHaveBeenCalledWith("run-1");
    expect(action(ok, "Copy its error").disabled).toBe("It didn't fail");

    const failed = runMenu({ ...run, ok: false, error: "Boom" } as RunSummary, c);
    action(failed, "Copy its error").run();
    expect(c.copyText).toHaveBeenCalledWith("Boom", "the error");
    expect(action(runMenu(run as RunSummary, commands(true)), "Run again with its input").disabled).toBe(
      "A run is going",
    );
  });
});
