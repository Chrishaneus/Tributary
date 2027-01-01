import { error, json } from "@sveltejs/kit";
import { ACCOUNT_PROVIDERS } from "#lib/common/constants";
import type { AccountProvider } from "#lib/common/types";
import { startConnect } from "#lib/server/accounts";
import { safeMessage } from "#lib/server/http/error-response.ts";
import type { RequestHandler } from "./$types";

/**
 * Starts connecting an account; answers with the network's sign-in address for the browser to open. With
 * ?with=…, it also asks for the network's optional permissions (LinkedIn's company pages).
 */
export const POST: RequestHandler = async ({
  params,
  url,
}) => {
  const provider = params.provider as AccountProvider;
  if (!ACCOUNT_PROVIDERS.includes(provider)) {
    error(404, "There's no such network.");
  }

  try {
    const withOptional = url.searchParams.has("with");
    return json({ url: startConnect(provider, `${url.origin}/api/accounts/callback`, withOptional) });
  } catch (failure) {
    error(400, safeMessage(failure));
  }
};
