import type { Workflow } from "#lib/common/types";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import { error } from "@sveltejs/kit";

/** Whether reading a request failed because it's over the web server's limit, which ends the body with this error. */
export const isTooLarge = (failure: unknown) => (failure as { status?: unknown } | null)?.status === 413;

export const TOO_LARGE = `The request is larger than this server takes (${process.env.BODY_SIZE_LIMIT || "512K"}). Send less, or set BODY_SIZE_LIMIT higher.`;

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
  } catch (failure) {
    if (isTooLarge(failure)) {
      error(413, TOO_LARGE);
    }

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
