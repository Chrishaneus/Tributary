import type { TextResult } from "#lib/server/engine/types.ts";
import {
  accountCall,
  LINKEDIN_VERSION,
  type StoredAccount,
} from "#lib/server/accounts";
import { attachmentMeta } from "#lib/server/nodes/files/attachment.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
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

const THREAD = /urn:li:(?:activity|share|ugcPost):\d+/;
const COMMENT = /urn:li:comment:\((?:urn:li:)?(activity|share|ugcPost):(\d+),(\d+)\)/;

/**
 * What to comment on, from a URN or an address copied from LinkedIn: a post's thread, and the comment in it
 * to reply to if there is one.
 */
export function commentTarget(place: string): {
  thread: string;
  parent?: string;
} {
  let text = place.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // Not encoded.
  }

  const comment = COMMENT.exec(text);
  if (comment) {
    const thread = `urn:li:${comment[1]}:${comment[2]}`;
    return { thread, parent: `urn:li:comment:(${thread},${comment[3]})` };
  }

  // A post's address ends in …-activity-7123456789-AbCd.
  const inAddress = /-(activity|share|ugcPost)-(\d+)/.exec(text);
  const thread = THREAD.exec(text)?.[0] ?? (inAddress && `urn:li:${inAddress[1]}:${inAddress[2]}`);
  if (!thread) {
    throw new Error("Give the post or comment to answer by its LinkedIn address or its urn:li:… id.");
  }

  return { thread };
}

/** A URN as part of an address: LinkedIn wants its brackets encoded too. */
const encodeUrn = (urn: string) => encodeURIComponent(urn).replace(/\(/g, "%28").replace(/\)/g, "%29");

/** Comments on a post, or replies to a comment. Comments are plain text, unlike posts. */
async function commentAs({
  actor,
  text,
  replyTo,
  account,
  token,
  signal,
  policy,
}: {
  actor: string;
  text: string;
  replyTo: string;
  account: StoredAccount;
  token: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const { thread, parent } = commentTarget(replyTo);
  const { response, data } = await accountCall({
    token,
    url: `${API}/socialActions/${encodeUrn(parent ?? thread)}/comments`,
    init: {
      method: "POST",
      headers: VERSION_HEADERS,
      json: { actor, object: thread, message: { text }, ...(parent ? { parentComment: parent } : {}) },
    },
    policy,
    signal,
    what: "Commenting",
  });

  const number = response.headers.get("x-restli-id");
  const id = data.commentUrn ?? (number ? `urn:li:comment:(${thread},${number})` : null);

  return {
    text: JSON.stringify(
      {
        id,
        url: `https://www.linkedin.com/feed/update/${thread}/`,
      },
      null,
      2,
    ),
    meta: { account: account.name, id },
  };
}

/** Who posts: the company page, or the connected member. */
function authorOf(
  config: LinkedInConfig,
  account: StoredAccount,
): string {
  if (config.author !== "organization") {
    return String(account.extra?.personUrn);
  }

  const organization = config.organizationId.trim().replace(/^urn:li:organization:/, "");
  if (!/^\d+$/.test(organization)) {
    throw new Error("Give the company page's organization id (the number in its admin address).");
  }

  return `urn:li:organization:${organization}`;
}

/** Posts or comments on LinkedIn as the connected member, or as a company page they administer. */
export async function runLinkedIn({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: LinkedInConfig;
  filled: {
    text: string;
    replyTo: string;
  };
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
    throw new Error(`The ${config.action} is empty.`);
  }

  const author = authorOf(config, account);
  if (config.action === "comment") {
    return commentAs({
      actor: author,
      text,
      replyTo: filled.replyTo,
      account,
      token,
      signal,
      policy,
    });
  }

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
