import { error, json } from "@sveltejs/kit";
import { runAndRecord } from "#lib/server/engine/run-and-record.ts";
import { readJson, workflowOr400 } from "#lib/server/http/request-body.ts";
import { findSavedWorkflow } from "#lib/server/storage/load-workflow.ts";
import { webhookTokenMatches } from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";

/**
 * Starts a saved workflow from another system and answers with its results when it finishes.
 * Auth: `Authorization: Bearer <token>`. Body: JSON. If it has a text "input" field, that is the run
 * input; otherwise the whole body is passed in as JSON text.
 */
export const POST: RequestHandler = async ({
  params,
  request,
}) => {
  const workflow = await findSavedWorkflow(params.id);
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  // The same answer for a missing workflow, a disabled webhook and a wrong token.
  if (!workflow || !webhookTokenMatches(workflow, token)) {
    error(404, "Not found");
  }

  const body = await readJson<unknown>(request);
  const input =
    typeof body === "object" && body !== null && typeof (body as { input?: unknown }).input === "string"
      ? (body as { input: string }).input
      : JSON.stringify(body);

  const summary = await runAndRecord({
    workflow: workflowOr400(workflow),
    input,
    trigger: "webhook",
    signal: request.signal,
  });

  return json(summary, { status: summary.ok ? 200 : 422 });
};
