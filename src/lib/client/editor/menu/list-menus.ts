// Right-click menus outside the canvas: on a workflow or a draft in the sidebar's Workflows tab, and on a
// run in History. Built as data like the canvas menus (canvas-menus.ts) and drawn by the same component.
import type { ListCommands, MenuEntry } from "#lib/client/editor/menu/types.ts";
import type { Draft } from "#lib/client/editor/types.ts";
import { groups } from "#lib/client/editor/menu/entries.ts";
import type { RunSummary, Workflow } from "#lib/common/types.ts";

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
  commands: ListCommands,
): MenuEntry[] {
  return groups(
    [
      {
        type: "action",
        label: hasDraft ? "Open (offers its draft)" : "Open",
        disabled: isOpen ? "It's open" : false,
        run: () => commands.openWorkflow(workflow),
      },
      { type: "action", label: "Duplicate", run: () => commands.duplicateWorkflow(workflow) },
      { type: "action", label: "Export…", run: () => commands.exportWorkflow(workflow) },
      { type: "action", label: "Copy workflow ID", run: () => commands.copyText(workflow.id, `the id ${workflow.id}`) },
    ],
    [{ type: "action", label: "Delete…", danger: true, run: () => commands.deleteWorkflow(workflow) }],
  );
}

/** A draft of a workflow that was never saved. */
export function draftMenu(
  draft: Draft,
  commands: ListCommands,
): MenuEntry[] {
  return groups(
    [{ type: "action", label: "Open", run: () => commands.openDraft(draft) }],
    [{ type: "action", label: "Discard…", danger: true, run: () => commands.discardDraft(draft) }],
  );
}

/** A run in History. */
export function runMenu(
  run: RunSummary,
  commands: ListCommands,
): MenuEntry[] {
  return groups(
    [
      { type: "action", label: "Show on the canvas", run: () => commands.showRun(run.id) },
      {
        type: "action",
        label: "Run again with its input",
        disabled: commands.running() ? "A run is going" : false,
        run: () => commands.rerun(run.id),
      },
    ],
    [
      { type: "action", label: "Copy its input", run: () => commands.copyRunInput(run.id) },
      {
        type: "action",
        label: "Copy its error",
        disabled: run.error ? false : "It didn't fail",
        run: () => commands.copyText(run.error ?? "", "the error"),
      },
      { type: "action", label: "Copy run ID", run: () => commands.copyText(run.id, `the id ${run.id}`) },
    ],
  );
}
