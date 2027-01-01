import { error, json } from "@sveltejs/kit";
import { decide } from "#lib/server/engine/approvals.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import type { RequestHandler } from "./$types";

/** Approves or rejects. Body: {"approved": true | false, "note"?: "…"}. */
export const POST: RequestHandler = async ({
  params,
  request,
}) => {
  const body = await readJson<{
    approved?: unknown;
    note?: unknown;
  }>(request);
  if (typeof body.approved !== "boolean") {
    error(400, "approved must be true or false.");
  }

  if (body.note !== undefined && typeof body.note !== "string") {
    error(400, "note must be text.");
  }

  if (!decide(params.id, body.approved, body.note ?? "")) {
    error(404, "That approval isn't waiting any more: it was answered, timed out, or its run stopped.");
  }

  return json({ ok: true });
};
