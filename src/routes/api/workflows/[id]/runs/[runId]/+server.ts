import { error, json } from "@sveltejs/kit";
import { getRun } from "#lib/server/storage/runs.ts";
import type { RequestHandler } from "./$types";

/** One past run, with every node's status and output. */
export const GET: RequestHandler = async ({ params }) => {
  let run;
  try {
    run = await getRun(params.id, params.runId);
  } catch {
    error(400, "Invalid workflow id");
  }

  if (!run) {
    error(404, "Run not found");
  }

  return json(run);
};
