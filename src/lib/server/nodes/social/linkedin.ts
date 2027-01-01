import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall, LINKEDIN_VERSION } from "#lib/server/accounts";
import { attachmentMeta } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import type { NetworkPolicy } from "#lib/server/security";
import type { LinkedInConfig } from "#lib/common/types";

/**
 * LinkedIn reads post text as its "little text" format, where these characters are markup; written as
 * they are, they make the post fail or get cut short, so they're escaped.
 */
export const escapeLittleText = (text: string) => text.replace(/[\\|{}@[\]()<>#*_~]/g, (character) => `\\${character}`);

const API = "https://api.linkedin.com/rest";
const VERSION_HEADERS = { "Linkedin-Version": LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0" };

/** Uploads an image for a post by `owner`; returns its URN. */
async function uploadImage({
  file,
  owner,
  token,
  signal,
  policy,
}: {
  file: Attachment;
  owner: string;
  token: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<string> {
  if (!["image/jpeg", "image/png", "image/gif"].includes(file.type)) {
    throw new Error(`LinkedIn posts take JPEG, PNG and GIF images; "${file.name}" isn't one.`);
  }

  const { data } = await accountCall({
    token,
    url: `${API}/images?action=initializeUpload`,
    init: { method: "POST", headers: VERSION_HEADERS, json: { initializeUploadRequest: { owner } } },
    policy,
    signal,
    what: "Starting the image's upload",
  });
  const { uploadUrl, image } = data.value as {
    uploadUrl: string;
    image: string;
  };

  await accountCall({
    token,
    url: uploadUrl,
    init: { method: "PUT", headers: { "content-type": file.type }, upload: file.bytes },
    policy,
    signal,
    what: "Uploading the image",
  });

  return image;
}

/** Posts text to LinkedIn as the connected member, or as a company page they administer. */
export async function runLinkedIn({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: LinkedInConfig;
  filled: { text: string };
  file?: Attachment;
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
  const image = file
    ? await uploadImage({
        file,
        owner: author,
        token,
        signal,
        policy,
      })
    : undefined;
  const { response } = await accountCall({
    token,
    url: `${API}/posts`,
    init: {
      method: "POST",
      headers: VERSION_HEADERS,
      json: {
        author,
        commentary: escapeLittleText(text),
        ...(image ? { content: { media: { id: image } } } : {}),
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
    meta: { account: account.name, id, ...attachmentMeta(file) },
  };
}
