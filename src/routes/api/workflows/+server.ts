import { json } from "@sveltejs/kit";
import { listWorkflows } from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => json(await listWorkflows());
