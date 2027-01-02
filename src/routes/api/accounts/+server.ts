import { providerStatuses, listAccounts } from "#lib/server/accounts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Connected accounts (never their tokens), and which networks have an app set up. */
export const GET: RequestHandler = async () =>
  json({
    accounts: await listAccounts(),
    providers: providerStatuses(),
  });
