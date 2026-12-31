import { error } from "@sveltejs/kit";
import type { Workflow } from "#lib/common/types.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";

/**
 * Reads a JSON request body. Requiring the JSON content type means a cross-site page
 * can't send these requests without a CORS preflight, which this app never allows.
 */
export async function readJson<T>(request: Request): Promise<T> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    error(415, "Expected a JSON request body");
  }

  try {
    return (await request.json()) as T;
  } catch {
    error(400, "The request body is not valid JSON");
  }
}

/** Parses a workflow from a request body, answering 400 with the reason if it isn't valid. */
export function workflowOr400(raw: unknown): Workflow {
  try {
    return parseWorkflow(raw);
  } catch (failure) {
    if (failure instanceof SchemaError) {
      error(400, failure.message);
    }

    throw failure;
  }
}
