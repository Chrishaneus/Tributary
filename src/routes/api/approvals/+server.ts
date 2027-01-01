import { json } from "@sveltejs/kit";
import { listApprovals } from "#lib/server/engine/approvals.ts";
import type { RequestHandler } from "./$types";

/** Everything waiting for someone to approve or reject. */
export const GET: RequestHandler = () => json(listApprovals());
