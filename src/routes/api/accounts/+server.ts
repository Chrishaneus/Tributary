import { json } from "@sveltejs/kit";
import { providerStatuses } from "#lib/server/accounts/connect.ts";
import { listAccounts } from "#lib/server/accounts/store.ts";
import type { RequestHandler } from "./$types";

/** Connected accounts (never their tokens), and which networks have an app set up. */
export const GET: RequestHandler = async () =>
  json({
    accounts: await listAccounts(),
    providers: providerStatuses(),
  });
