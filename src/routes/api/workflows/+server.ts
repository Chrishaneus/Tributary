import { listWorkflows } from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

export const GET: RequestHandler = async () => json(await listWorkflows());
