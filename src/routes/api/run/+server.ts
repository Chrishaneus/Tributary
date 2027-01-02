import type { RunEvent } from "#lib/common/types";
import {
  keepRun,
  startRecord,
  trackRun,
} from "#lib/server/engine/run-and-record.ts";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { safeMessage } from "#lib/server/http/error-response.ts";
import { readJson, workflowOr400 } from "#lib/server/http/request-body.ts";
import { findSavedWorkflow } from "#lib/server/storage/load-workflow.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import type { RequestHandler } from "./$types";
import { error } from "@sveltejs/kit";

/** Runs a workflow and streams RunEvents back as newline-delimited JSON. */
export const POST: RequestHandler = async ({ request }) => {
  const payload = await readJson<{
    workflow?: unknown;
    input?: unknown;
  }>(request);
  if (payload.workflow === undefined) {
    error(400, "Missing workflow");
  }

  if (payload.input !== undefined && typeof payload.input !== "string") {
    error(400, "input must be text.");
  }

  const workflow = workflowOr400(payload.workflow);
  const input = payload.input as string | undefined;

  // Runs of saved workflows are kept in their history.
  const recorder = (await findSavedWorkflow(workflow.id).catch(() => null))
    ? createRunRecorder(workflow, input ?? "", "editor")
    : undefined;

  const encoder = new TextEncoder();
  // Stops the run when the browser disconnects or the user presses Stop.
  const controller = new AbortController();

  request.signal.addEventListener("abort", () => controller.abort());

  /** Runs the workflow, writing each event to the browser and, for a saved workflow, to its history. */
  const streamRun = async (stream: ReadableStreamDefaultController<Uint8Array>) => {
    const emit = (event: RunEvent) => {
      recorder?.observe(event);
      if (!controller.signal.aborted) {
        stream.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
    };

    if (recorder) {
      await startRecord(recorder);
    }

    emit({
      type: "run-start",
      runId: recorder?.record.id ?? crypto.randomUUID(),
    });

    try {
      await runWorkflow({
        workflow,
        triggerInput: input,
        report: emit,
        signal: controller.signal,
      });
    } catch (error) {
      emit({
        type: "run-end",
        ok: false,
        outputs: {},
        error: safeMessage(error),
      });
    }

    if (recorder) {
      await keepRun(recorder);
    }

    try {
      stream.close();
    } catch {
      // The client already went away.
    }
  };

  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      return trackRun(streamRun(stream));
    },
    cancel() {
      controller.abort();
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
};
