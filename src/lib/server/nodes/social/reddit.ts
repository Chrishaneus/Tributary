import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall, type StoredAccount } from "#lib/server/accounts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import { attachmentMeta, checkAttachmentSize, uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import { guardedFetch, type NetworkPolicy } from "#lib/server/security";
import type { RedditConfig } from "#lib/common/types";

const API = "https://oauth.reddit.com";

/** Reddit asks every app to name itself, and whose it is, in its User-Agent. */
export const redditAgent = (account?: string) =>
  `web:tributary:1.0${account ? ` (by /u/${account.replace(/^u\//, "")})` : ""}`;

/** Reddit reports some failures as a 200 with a list of [code, message, field]. */
function checkErrors(
  data: Record<string, unknown>,
  what: string,
) {
  const errors = ((data.json as { errors?: string[][] } | undefined)?.errors ?? []).filter((error) => error.length);
  if (errors.length) {
    throw new Error(`${what} failed: ${errors.map((error) => error[1] ?? error[0]).join("; ")}.`);
  }
}

/** One Reddit node's run as a connected account. */
interface RedditRun {
  config: RedditConfig;
  filled: {
    title: string;
    text: string;
    url: string;
    thingId: string;
  };
  /** A picture post's picture. */
  file?: Attachment;
  account: StoredAccount;
  token: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

/** The node's subreddit, without the r/ people often write before it. */
function subredditName(config: RedditConfig): string {
  const subreddit = config.subreddit.trim().replace(/^\/?r\//, "");
  if (!/^\w{2,21}$/.test(subreddit)) {
    throw new Error("Enter the subreddit's name, such as webdev.");
  }

  return subreddit;
}

async function readNewest({
  config,
  token,
  headers,
  signal,
  policy,
}: RedditRun): Promise<TextResult> {
  const subreddit = subredditName(config);
  const { data } = await accountCall({
    token,
    url: `${API}/r/${subreddit}/new?limit=${config.limit}&raw_json=1`,
    init: { headers },
    policy,
    signal,
    what: "Reading the subreddit",
  });

  const posts = ((data.data as { children?: { data: Record<string, unknown> }[] })?.children ?? []).map((child) => {
    const post = child.data;
    return {
      id: post.name,
      title: post.title,
      author: post.author,
      text: post.selftext || "",
      url: post.url,
      permalink: `https://www.reddit.com${post.permalink}`,
      createdAt: typeof post.created_utc === "number" ? new Date(post.created_utc * 1000).toISOString() : null,
    };
  });

  return { text: JSON.stringify(posts, null, 2), meta: { subreddit, posts: posts.length } };
}

/** A post's id from its full name (t3_…) or its address. */
function postIdFrom(post: string): string {
  const id = /^t3_(\w+)$/.exec(post.trim())?.[1] ?? /\/comments\/(\w+)/.exec(post)?.[1];
  if (!id) {
    throw new Error("Give the post by its full name (t3_…) or its address.");
  }

  return id;
}

/** One entry of a Reddit listing: a comment (t1), or "more" standing for comments left out. */
interface Thing {
  kind: string;
  data: Record<string, unknown>;
}

const childrenOf = (listing: unknown): Thing[] =>
  (listing as { data?: { children?: Thing[] } } | undefined)?.data?.children ?? [];

/** How many replies a comment has at the next level, with the ones Reddit left out. */
const countReplies = (comment: Record<string, unknown>) =>
  childrenOf(comment.replies).reduce(
    (total, child) => total + (child.kind === "more" ? Number(child.data.count ?? 0) : 1),
    0,
  );

async function readComments({
  config,
  filled,
  token,
  headers,
  signal,
  policy,
}: RedditRun): Promise<TextResult> {
  const post = postIdFrom(filled.thingId);
  // Reddit's limit counts replies too, so the most is asked for, and the node's own limit applied after.
  const { data } = await accountCall({
    token,
    url: `${API}/comments/${post}?sort=new&depth=2&limit=500&raw_json=1`,
    init: { headers },
    policy,
    signal,
    what: "Reading comments",
  });

  // The answer is two listings: the post, then its comments.
  const comments = childrenOf((data as unknown as unknown[])[1])
    .filter((child) => child.kind === "t1")
    .slice(0, config.limit)
    .map(({ data: comment }) => ({
      id: comment.name,
      text: comment.body,
      author: comment.author,
      permalink: `https://www.reddit.com${comment.permalink}`,
      createdAt: typeof comment.created_utc === "number" ? new Date(comment.created_utc * 1000).toISOString() : null,
      replies: countReplies(comment),
    }));

  return { text: JSON.stringify(comments, null, 2), meta: { post: `t3_${post}`, comments: comments.length } };
}

async function comment({
  filled,
  account,
  token,
  headers,
  signal,
  policy,
}: RedditRun): Promise<TextResult> {
  const thing = filled.thingId.trim();
  if (!/^t[13]_\w+$/.test(thing)) {
    throw new Error("Give the post (t3_…) or comment (t1_…) to reply to by its full name.");
  }

  if (!filled.text.trim()) {
    throw new Error("The comment is empty.");
  }

  const { data } = await accountCall({
    token,
    url: `${API}/api/comment`,
    init: { method: "POST", headers, form: { thing_id: thing, text: filled.text, api_type: "json" } },
    policy,
    signal,
    what: "Commenting",
  });

  checkErrors(data, "Commenting");
  const made =
    (data.json as { data?: { things?: { data: Record<string, unknown> }[] } })?.data?.things?.[0]?.data ?? {};

  return {
    text: JSON.stringify(
      {
        id: made.name ?? null,
        permalink: made.permalink ? `https://www.reddit.com${made.permalink}` : null,
      },
      null,
      2,
    ),
    meta: { account: account.name, id: made.name },
  };
}

/**
 * Uploads a picture for a post; returns its address. Reddit doesn't document this: it gives out a form for
 * its storage, which takes the file. It works as in PRAW 8, the usual Python library for Reddit.
 */
async function uploadPicture({
  file,
  token,
  headers,
  signal,
  policy,
}: Pick<RedditRun, "token" | "headers" | "signal" | "policy"> & { file: Attachment }): Promise<string> {
  checkAttachmentSize(file, "Reddit", 20);

  const { data } = await accountCall({
    token,
    url: `${API}/api/media/asset.json`,
    init: { method: "POST", headers, form: { filepath: file.name, mimetype: file.type } },
    policy,
    signal,
    what: "Starting the picture's upload",
  });
  const lease = data.args as {
    action: string;
    fields: {
      name: string;
      value: string;
    }[];
  };
  const fields = Object.fromEntries(lease.fields.map(({ name, value }) => [name, value]));
  const storage = `https:${lease.action}`;
  const response = await guardedFetch(
    storage,
    {
      method: "POST",
      headers: {},
      body: uploadForm(fields, "file", file),
      signal,
    },
    policy,
  );

  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`Uploading the picture to Reddit failed (${response.status}).`);
  }

  return `${storage}/${fields.key}`;
}

async function submitPost({
  config,
  filled,
  file,
  account,
  token,
  headers,
  signal,
  policy,
}: RedditRun): Promise<TextResult> {
  const subreddit = subredditName(config);
  const title = filled.title.trim();
  if (!title) {
    throw new Error("The post needs a title.");
  }

  if (config.kind === "link" && !/^https?:\/\/\S+$/.test(filled.url.trim())) {
    throw new Error("A link post needs an http(s) address.");
  }

  if (config.kind === "image" && file?.kind !== "image") {
    throw new Error(file ? `"${file.name}" isn't a picture.` : "Give the picture to post.");
  }

  const contents: Record<string, string> =
    config.kind === "self"
      ? { text: filled.text }
      : {
          url: file
            ? await uploadPicture({
                file,
                token,
                headers,
                signal,
                policy,
              })
            : filled.url.trim(),
        };
  const { data } = await accountCall({
    token,
    url: `${API}/api/submit`,
    init: {
      method: "POST",
      headers,
      form: {
        sr: subreddit,
        kind: config.kind,
        title,
        ...contents,
        api_type: "json",
      },
    },
    policy,
    signal,
    what: "Posting",
  });

  checkErrors(data, "Posting");
  const made = (data.json as { data?: Record<string, unknown> })?.data ?? {};

  return {
    text: JSON.stringify(
      {
        id: made.name ?? null,
        // A picture's post is made a little later: Reddit gives no id, only the account's page with its posts.
        url: made.url ?? made.user_submitted_page ?? null,
      },
      null,
      2,
    ),
    meta: { account: account.name, subreddit, id: made.name, ...attachmentMeta(file) },
  };
}

/** Submits a post to a subreddit, comments on a post or comment, or reads newest posts or a post's comments. */
export async function runReddit({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: RedditConfig;
  filled: {
    title: string;
    text: string;
    url: string;
    thingId: string;
  };
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const { account, token } = await accountFor({
    key: config.account,
    provider: "reddit",
    policy,
    signal,
  });
  const headers = { "user-agent": redditAgent(account.name) };
  const run: RedditRun = { config, filled, file, account, token, headers, signal, policy };
  switch (config.action) {
    case "new":
      return readNewest(run);
    case "comments":
      return readComments(run);
    case "comment":
      return comment(run);
    case "post":
      return submitPost(run);
  }
}
