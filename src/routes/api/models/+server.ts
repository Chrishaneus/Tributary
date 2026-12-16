import { json } from "@sveltejs/kit";
import { listModels } from "#lib/server/claude/client.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => json(await listModels());
