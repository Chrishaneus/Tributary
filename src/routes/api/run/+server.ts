import { error } from "@sveltejs/kit";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { readJson, workflowOr400 } from "#lib/server/request-body.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { getWorkflow } from "#lib/server/storage/workflows.ts";
import type { RunEvent } from "#lib/common/types.ts";
import type { RequestHandler } from "./$types";

/** Runs a workflow and streams RunEvents back as newline-delimited JSON. */
export const POST: RequestHandler = async ({ request }) => {
  const payload = await readJson<{
    workflow?: unknown;
    input?: unknown;
  }>(request);
  if (payload.workflow === undefined) error(400, "Missing workflow");
  if (payload.input !== undefined && typeof payload.input !== "string") error(400, "input must be text.");

  const workflow = workflowOr400(payload.workflow);
  const input = payload.input as string | undefined;

  // Runs of saved workflows are kept in their history.
  const recorder = (await isSaved(workflow.id)) ? createRunRecorder(workflow, input ?? "", "editor") : undefined;

  const encoder = new TextEncoder();
  // Stops the run when the browser disconnects or the user presses Stop.
  const controller = new AbortController();
  request.signal.addEventListener("abort", () => controller.abort());

  const body = new ReadableStream<Uint8Array>({
    async start(stream) {
      const emit = (event: RunEvent) => {
        recorder?.observe(event);
        if (!controller.signal.aborted) stream.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      emit({ type: "run-start", runId: recorder?.record.id ?? crypto.randomUUID() });

      try {
        await runWorkflow({ workflow, triggerInput: input, report: emit, signal: controller.signal });
      } catch (err) {
        emit({ type: "run-end", ok: false, outputs: {}, error: (err as Error).message });
      }

      await recorder?.save().catch((err) => console.error("Couldn't save the run to history:", err));

      try {
        stream.close();
      } catch {
        // The client already went away.
      }
    },
    cancel() {
      controller.abort();
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
};

async function isSaved(id: string): Promise<boolean> {
  try {
    return (await getWorkflow(id)) !== null;
  } catch {
    return false; // Ids that can't be stored can't have history either.
  }
}
