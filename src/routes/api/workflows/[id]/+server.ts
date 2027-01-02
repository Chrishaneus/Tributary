import { error, json } from "@sveltejs/kit";
import { stopMessageTrigger, syncMessageTrigger } from "#lib/server/messages/message-triggers.ts";
import { readJson, workflowOr400 } from "#lib/server/http/request-body.ts";
import { deleteRuns } from "#lib/server/storage/runs.ts";
import { stopSchedule, syncSchedule } from "#lib/server/engine/scheduler.ts";
import {
  deleteWorkflow,
  getWorkflow,
  InvalidIdError,
  saveWorkflow,
} from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";

/** Turns a bad id into a 400 instead of a server error. */
async function withValidId<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (failure) {
    if (failure instanceof InvalidIdError) {
      error(400, failure.message);
    }

    throw failure;
  }
}

export const GET: RequestHandler = ({ params }) =>
  withValidId(async () => {
    const workflow = await getWorkflow(params.id);
    if (!workflow) {
      error(404, "Workflow not found");
    }

    return json(workflow);
  });

export const PUT: RequestHandler = async ({
  params,
  request,
}) => {
  const workflow = workflowOr400(await readJson<unknown>(request));
  return withValidId(async () => {
    // The webhook token is only changed through /webhook, never by saving from the editor.
    const existing = await getWorkflow(params.id);
    const { webhook: _ignored, ...fields } = workflow;
    const saved = await saveWorkflow({
      ...fields,
      id: params.id,
      ...(existing?.webhook ? { webhook: existing.webhook } : {}),
    });

    syncSchedule(saved);
    syncMessageTrigger(saved);

    return json(saved);
  });
};

export const DELETE: RequestHandler = ({ params }) =>
  withValidId(async () => {
    stopSchedule(params.id);
    stopMessageTrigger(params.id);
    await deleteWorkflow(params.id);
    await deleteRuns(params.id);
    return new Response(null, { status: 204 });
  });
