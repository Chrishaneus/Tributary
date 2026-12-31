import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall } from "#lib/server/accounts/connect.ts";
import { GRAPH, metaPage } from "#lib/server/nodes/social/meta.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";
import type { FacebookConfig } from "#lib/common/types.ts";

/** Posts to a Facebook Page, or reads a post's comments. */
export async function runFacebook({
  config,
  filled,
  signal,
  policy,
}: {
  config: FacebookConfig;
  filled: {
    message: string;
    link: string;
    postId: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const page = await metaPage(config.account, config.page);
  if (config.action === "comments") {
    const postId = filled.postId.trim();
    if (!postId) {
      throw new Error("Enter the post's id.");
    }

    const params = new URLSearchParams({
      fields: "id,message,from,created_time",
      filter: "toplevel",
      limit: String(config.limit),
    });
    const { data } = await accountCall({
      token: page.accessToken,
      url: `${GRAPH}/${encodeURIComponent(postId)}/comments?${params}`,
      init: {},
      policy,
      signal,
      what: "Reading comments",
    });

    const comments = ((data.data as Record<string, unknown>[]) ?? []).map((comment) => ({
      id: comment.id,
      message: comment.message,
      from: (comment.from as { name?: string } | undefined)?.name,
      createdAt: comment.created_time,
    }));

    return { text: JSON.stringify(comments, null, 2), meta: { page: page.name, comments: comments.length } };
  }

  const message = filled.message.trim();
  const link = filled.link.trim();
  if (!message && !link) {
    throw new Error("The post is empty: give it a message or a link.");
  }

  if (link && !/^https?:\/\/\S+$/.test(link)) {
    throw new Error("The link must be an http:// or https:// address.");
  }

  const { data } = await accountCall({
    token: page.accessToken,
    url: `${GRAPH}/${page.id}/feed`,
    init: { method: "POST", form: { ...(message ? { message } : {}), ...(link ? { link } : {}) } },
    policy,
    signal,
    what: "Posting to the Page",
  });

  const id = String(data.id);

  return {
    text: JSON.stringify(
      {
        id,
        url: `https://www.facebook.com/${id}`,
      },
      null,
      2,
    ),
    meta: { page: page.name, id },
  };
}
