import { error, json } from "@sveltejs/kit";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import { readJson, workflowOr400 } from "#lib/server/request-body.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { getWorkflow, InvalidIdError, webhookTokenMatches } from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";

/**
 * Starts a saved workflow from another system and answers with its results when it finishes.
 * Auth: `Authorization: Bearer <token>`. Body: JSON. If it has a text "input" field, that is the run
 * input; otherwise the whole body is passed in as JSON text.
 */
export const POST: RequestHandler = async ({ params, request }) => {
  let workflow;
  try {
    workflow = await getWorkflow(params.id);
  } catch (err) {
    if (err instanceof InvalidIdError) error(404, "Not found");
    throw err;
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  // The same answer for a missing workflow, a disabled webhook and a wrong token.
  if (!workflow || !webhookTokenMatches(workflow, token)) error(404, "Not found");

  const body = await readJson<unknown>(request);
  const input =
    typeof body === "object" && body !== null && typeof (body as { input?: unknown }).input === "string"
      ? (body as { input: string }).input
      : JSON.stringify(body);

  const parsed = workflowOr400(workflow);
  const recorder = createRunRecorder(parsed, input, "webhook");
  const summary = await runToCompletion({ workflow: parsed, input, signal: request.signal, observe: recorder.observe });
  await recorder.save().catch((err) => console.error("Couldn't save the run to history:", err));

  return json(summary, { status: summary.ok ? 200 : 422 });
};
