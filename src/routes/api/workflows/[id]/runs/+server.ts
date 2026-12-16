import { error, json } from "@sveltejs/kit";
import { listRuns } from "#lib/server/storage/runs.ts";
import type { RequestHandler } from "./$types";

/** The workflow's past runs, newest first, without node details. */
export const GET: RequestHandler = async ({ params }) => {
  try {
    return json(await listRuns(params.id));
  } catch {
    error(400, "Invalid workflow id");
  }
};
