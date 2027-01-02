import { disconnectAccount } from "#lib/server/accounts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Forgets a connected account and its tokens. */
export const DELETE: RequestHandler = async ({ params }) => {
  await disconnectAccount(params.key);
  return json({ ok: true });
};
