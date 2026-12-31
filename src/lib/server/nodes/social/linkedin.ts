import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall } from "#lib/server/accounts/connect.ts";
import { LINKEDIN_VERSION } from "#lib/server/accounts/providers.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";
import type { LinkedInConfig } from "#lib/common/types.ts";

/**
 * LinkedIn reads post text as its "little text" format, where these characters are markup; written as
 * they are, they make the post fail or get cut short, so they're escaped.
 */
export const escapeLittleText = (text: string) => text.replace(/[\\|{}@[\]()<>#*_~]/g, (character) => `\\${character}`);

/** Posts text to LinkedIn as the connected member, or as a company page they administer. */
export async function runLinkedIn({
  config,
  filled,
  signal,
  policy,
}: {
  config: LinkedInConfig;
  filled: { text: string };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const { account, token } = await accountFor({
    key: config.account,
    provider: "linkedin",
    policy,
    signal,
  });
  const text = filled.text.trim();
  if (!text) {
    throw new Error("The post is empty.");
  }

  const organization = config.organizationId.trim().replace(/^urn:li:organization:/, "");
  if (config.author === "organization" && !/^\d+$/.test(organization)) {
    throw new Error("Give the company page's organization id (the number in its admin address).");
  }

  const author =
    config.author === "organization" ? `urn:li:organization:${organization}` : String(account.extra?.personUrn);
  const { response } = await accountCall({
    token,
    url: "https://api.linkedin.com/rest/posts",
    init: {
      method: "POST",
      headers: { "Linkedin-Version": LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0" },
      json: {
        author,
        commentary: escapeLittleText(text),
        visibility: config.visibility,
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      },
    },
    policy,
    signal,
    what: config.author === "organization" ? "Posting as the company page" : "Posting",
  });

  // The new post's URN comes back in a header, not the body.
  const id = response.headers.get("x-restli-id");

  return {
    text: JSON.stringify(
      {
        id,
        url: id ? `https://www.linkedin.com/feed/update/${id}/` : null,
      },
      null,
      2,
    ),
    meta: { account: account.name, id },
  };
}
