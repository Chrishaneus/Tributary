import { json } from "@sveltejs/kit";
import { readJson, workflowOr400 } from "#lib/server/http/request-body.ts";
import type { RequestHandler } from "./$types";

/**
 * Checks an imported workflow file and returns it in normal form, with missing settings filled in.
 * Nothing is saved: the editor opens the result as a new workflow. A generator reply ({ workflow,
 * summary, … }, such as one pasted from another chat) opens its workflow.
 */
export const POST: RequestHandler = async ({ request }) => {
  const body = await readJson<unknown>(request);
  const raw =
    typeof body === "object" && body !== null && !("nodes" in body) && "workflow" in body
      ? (body as { workflow: unknown }).workflow
      : body;
  const { webhook: _token, ...workflow } = workflowOr400(raw);

  return json(workflow);
};
