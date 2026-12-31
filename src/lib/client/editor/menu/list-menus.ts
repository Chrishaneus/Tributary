// Right-click menus outside the canvas: on a workflow or a draft in the sidebar's Workflows tab, and on a
// run in History. Built as data like the canvas menus (canvas-menus.ts) and drawn by the same component.
import type { Draft } from "#lib/client/editor/drafts.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
import { groups } from "#lib/client/editor/menu/entries.ts";
import type { RunSummary, Workflow } from "#lib/common/types.ts";

/** What the list menus can ask the editor to do. */
export interface ListCommands {
  openWorkflow: (workflow: Workflow) => void;
  /** Opens a copy of a saved workflow as a new, unsaved one. */
  duplicateWorkflow: (workflow: Workflow) => void;
  exportWorkflow: (workflow: Workflow) => void;
  deleteWorkflow: (workflow: Workflow) => void;
  openDraft: (draft: Draft) => void;
  discardDraft: (draft: Draft) => void;
  showRun: (runId: string) => void;
  /** Runs the open workflow again with a past run's input. */
  rerun: (runId: string) => void;
  /** Copies the input a past run started with. */
  copyRunInput: (runId: string) => void;
  copyText: (text: string, what: string) => void;
  /** Whether a run is going, which rules out starting another. */
  running: () => boolean;
}

/** A saved workflow in the sidebar. */
export function workflowMenu(
  workflow: Workflow,
  {
    isOpen,
    hasDraft,
  }: {
    isOpen: boolean;
    hasDraft: boolean;
  },
  c: ListCommands,
): MenuEntry[] {
  return groups(
    [
      {
        type: "action",
        label: hasDraft ? "Open (offers its draft)" : "Open",
        disabled: isOpen ? "It's open" : false,
        run: () => c.openWorkflow(workflow),
      },
      { type: "action", label: "Duplicate", run: () => c.duplicateWorkflow(workflow) },
      { type: "action", label: "Export…", run: () => c.exportWorkflow(workflow) },
      { type: "action", label: "Copy workflow ID", run: () => c.copyText(workflow.id, `the id ${workflow.id}`) },
    ],
    [{ type: "action", label: "Delete…", danger: true, run: () => c.deleteWorkflow(workflow) }],
  );
}

/** A draft of a workflow that was never saved. */
export function draftMenu(draft: Draft, c: ListCommands): MenuEntry[] {
  return groups(
    [{ type: "action", label: "Open", run: () => c.openDraft(draft) }],
    [{ type: "action", label: "Discard…", danger: true, run: () => c.discardDraft(draft) }],
  );
}

/** A run in History. */
export function runMenu(run: RunSummary, c: ListCommands): MenuEntry[] {
  return groups(
    [
      { type: "action", label: "Show on the canvas", run: () => c.showRun(run.id) },
      {
        type: "action",
        label: "Run again with its input",
        disabled: c.running() ? "A run is going" : false,
        run: () => c.rerun(run.id),
      },
    ],
    [
      { type: "action", label: "Copy its input", run: () => c.copyRunInput(run.id) },
      {
        type: "action",
        label: "Copy its error",
        disabled: run.error ? false : "It didn't fail",
        run: () => c.copyText(run.error ?? "", "the error"),
      },
      { type: "action", label: "Copy run ID", run: () => c.copyText(run.id, `the id ${run.id}`) },
    ],
  );
}
