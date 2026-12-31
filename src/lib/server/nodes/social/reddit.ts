import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall } from "#lib/server/accounts/connect.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";
import type { StoredAccount } from "#lib/server/accounts/store.ts";
import type { RedditConfig } from "#lib/common/types.ts";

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

async function submitPost({
  config,
  filled,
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
        ...(config.kind === "link" ? { url: filled.url.trim() } : { text: filled.text }),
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
        url: made.url ?? null,
      },
      null,
      2,
    ),
    meta: { account: account.name, subreddit, id: made.name },
  };
}

/** Submits a post to a subreddit, comments on a post or comment, or reads a subreddit's newest posts. */
export async function runReddit({
  config,
  filled,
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
  const run: RedditRun = { config, filled, account, token, headers, signal, policy };
  switch (config.action) {
    case "new":
      return readNewest(run);
    case "comment":
      return comment(run);
    case "post":
      return submitPost(run);
  }
}
