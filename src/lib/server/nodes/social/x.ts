import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall, type StoredAccount } from "#lib/server/accounts";
import { attachmentMeta } from "#lib/server/nodes/files/attachment.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import { uploadToX } from "#lib/server/nodes/social/x-media.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import type { NetworkPolicy } from "#lib/server/security";
import type { XConfig } from "#lib/common/types";

const API = "https://api.x.com/2";

/** The posts that lately named the account. */
async function readMentions({
  account,
  token,
  limit,
  signal,
  policy,
}: {
  account: StoredAccount;
  token: string;
  limit: number;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const params = new URLSearchParams({
    max_results: String(limit),
    "tweet.fields": "created_at,author_id,conversation_id",
    expansions: "author_id",
    "user.fields": "username",
  });

  const { data } = await accountCall({
    token,
    url: `${API}/users/${account.id}/mentions?${params}`,
    init: {},
    policy,
    signal,
    what: "Reading mentions",
  });

  const users = new Map(
    (
      (
        data.includes as {
          users?: {
            id: string;
            username: string;
          }[];
        }
      )?.users ?? []
    ).map((user) => [user.id, user.username]),
  );

  const posts = ((data.data as Record<string, string>[]) ?? []).map((post) => ({
    id: post.id,
    text: post.text,
    author: users.get(post.author_id) ? `@${users.get(post.author_id)}` : post.author_id,
    createdAt: post.created_at,
    url: `https://x.com/i/status/${post.id}`,
  }));

  return { text: JSON.stringify(posts, null, 2), meta: { account: account.name, posts: posts.length } };
}

/** Posts to X, replies to a post, or reads the account's recent mentions. */
export async function runX({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: XConfig;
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
    provider: "x",
    policy,
    signal,
  });
  if (config.action === "mentions") {
    return readMentions({
      account,
      token,
      limit: config.maxResults,
      signal,
      policy,
    });
  }

  const text = filled.text.trim();
  if (!text && !file) {
    throw new Error("The post is empty.");
  }

  const replyTo = filled.replyTo.trim().replace(/^.*\/status\/(\d+).*$/, "$1");
  if (config.action === "reply" && !/^\d+$/.test(replyTo)) {
    throw new Error("Give the post to reply to as its id or its address (https://x.com/…/status/123…).");
  }

  const mediaId = file
    ? await uploadToX({
        file,
        token,
        signal,
        policy,
      })
    : undefined;
  const { data } = await accountCall({
    token,
    url: `${API}/tweets`,
    init: {
      method: "POST",
      json: {
        ...(text ? { text } : {}),
        ...(mediaId ? { media: { media_ids: [mediaId] } } : {}),
        ...(config.action === "reply" ? { reply: { in_reply_to_tweet_id: replyTo } } : {}),
      },
    },
    policy,
    signal,
    what: config.action === "reply" ? "Replying" : "Posting",
  });

  const id = (data.data as { id: string }).id;

  return {
    text: JSON.stringify(
      {
        id,
        url: `https://x.com/i/status/${id}`,
      },
      null,
      2,
    ),
    meta: { account: account.name, id, ...attachmentMeta(file) },
  };
}
