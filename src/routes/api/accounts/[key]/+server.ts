import { json } from "@sveltejs/kit";
import { disconnectAccount } from "#lib/server/accounts/connect.ts";
import type { RequestHandler } from "./$types";

/** Forgets a connected account and its tokens. */
export const DELETE: RequestHandler = async ({ params }) => {
  await disconnectAccount(params.key);
  return json({ ok: true });
};
