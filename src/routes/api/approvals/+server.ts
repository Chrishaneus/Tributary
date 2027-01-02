import { listApprovals } from "#lib/server/engine/approvals.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Everything waiting for someone to approve or reject. */
export const GET: RequestHandler = () => json(listApprovals());
