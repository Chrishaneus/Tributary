import { json } from "@sveltejs/kit";
import { readJson, workflowOr400 } from "#lib/server/request-body.ts";
import type { RequestHandler } from "./$types";

/**
 * Checks an imported workflow file and returns it in normal form, with missing settings filled in.
 * Nothing is saved: the editor opens the result as a new workflow.
 */
export const POST: RequestHandler = async ({ request }) => {
  const { webhook: _token, ...workflow } = workflowOr400(await readJson<unknown>(request));
  return json(workflow);
};
