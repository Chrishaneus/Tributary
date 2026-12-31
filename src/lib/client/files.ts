import type { Workflow } from "#lib/common/types.ts";

/** Downloads a workflow as a `.workflow.json` file. The webhook token is left out. */
export function downloadWorkflow(workflow: Workflow): void {
  const { webhook: _token, updatedAt: _updated, ...rest } = workflow;
  const blob = new Blob([JSON.stringify(rest, null, 2)], { type: "application/json" });
  const link = document.createElement("a");

  link.href = URL.createObjectURL(blob);
  link.download = `${workflow.name.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "workflow"}.workflow.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Reads a file the user picked as JSON. The server checks that it's a workflow. */
export async function readJsonFile(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error("the file isn't JSON");
  }
}
