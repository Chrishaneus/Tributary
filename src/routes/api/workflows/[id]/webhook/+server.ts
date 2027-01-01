import { error, json } from "@sveltejs/kit";
import { readJson } from "#lib/server/http/request-body.ts";
import { InvalidIdError, setWebhook } from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";

/**
 * Turns a saved workflow's webhook on (with a new token) or off. Body: {"enabled": true | false}.
 * Returns the webhook and the workflow's new save time.
 */
export const POST: RequestHandler = async ({
  params,
  request,
}) => {
  const { enabled } = await readJson<{ enabled?: unknown }>(request);
  if (typeof enabled !== "boolean") {
    error(400, "enabled must be true or false.");
  }

  try {
    const workflow = await setWebhook(params.id, enabled);
    if (!workflow) {
      error(404, "Save the workflow before turning on its webhook.");
    }

    return json({
      webhook: workflow.webhook ?? null,
      updatedAt: workflow.updatedAt,
    });
  } catch (failure) {
    if (failure instanceof InvalidIdError) {
      error(400, failure.message);
    }

    throw failure;
  }
};
