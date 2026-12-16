import { error, json } from "@sveltejs/kit";
import { readJson } from "#lib/server/http.ts";
import { deleteWorkflow, getWorkflow, InvalidIdError, saveWorkflow } from "#lib/server/storage.ts";
import type { Workflow } from "#lib/types.ts";
import type { RequestHandler } from "./$types";

/** Turns a bad id into a 400 instead of a server error. */
async function withValidId<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof InvalidIdError) error(400, err.message);
    throw err;
  }
}

export const GET: RequestHandler = ({ params }) =>
  withValidId(async () => {
    const workflow = await getWorkflow(params.id);
    if (!workflow) error(404, "Workflow not found");
    return json(workflow);
  });

export const PUT: RequestHandler = async ({ params, request }) => {
  const body = await readJson<Workflow>(request);
  if (!body?.name || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) {
    error(400, "A workflow needs a name, nodes and edges.");
  }
  return withValidId(async () => json(await saveWorkflow({ ...body, id: params.id })));
};

export const DELETE: RequestHandler = ({ params }) =>
  withValidId(async () => {
    await deleteWorkflow(params.id);
    return new Response(null, { status: 204 });
  });
