import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall } from "#lib/server/accounts/connect.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { GRAPH, metaPage } from "#lib/server/nodes/social/meta.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";
import type { InstagramConfig } from "#lib/common/types.ts";

/** How often, and how long, to wait for Instagram to finish processing a post before publishing it. */
export const PROCESSING = { intervalMs: 5000, tries: 60 };

/** Publishes a photo or a reel on an Instagram account linked to a Page, or reads a post's comments. */
export async function runInstagram({
  config,
  filled,
  signal,
  policy,
}: {
  config: InstagramConfig;
  filled: {
    mediaUrl: string;
    caption: string;
    mediaId: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const page = await metaPage(config.account, config.page);
  const instagram = page.instagram;
  if (!instagram) {
    throw new Error(`The Page ${page.name} has no linked Instagram business or creator account.`);
  }

  const call = (
    url: string,
    init: Parameters<typeof accountCall>[0]["init"],
    what: string,
  ) =>
    accountCall({
      token: page.accessToken,
      url,
      init,
      policy,
      signal,
      what,
    });

  if (config.action === "comments") {
    const mediaId = filled.mediaId.trim();
    if (!mediaId) {
      throw new Error("Enter the post's media id.");
    }

    const params = new URLSearchParams({
      fields: "id,text,username,timestamp",
      limit: String(config.limit),
    });
    const { data } = await call(`${GRAPH}/${encodeURIComponent(mediaId)}/comments?${params}`, {}, "Reading comments");
    const comments = ((data.data as Record<string, unknown>[]) ?? []).map((comment) => ({
      id: comment.id,
      text: comment.text,
      username: comment.username,
      createdAt: comment.timestamp,
    }));

    return {
      text: JSON.stringify(comments, null, 2),
      meta: { account: `@${instagram.username}`, comments: comments.length },
    };
  }

  const mediaUrl = filled.mediaUrl.trim();
  if (!/^https:\/\/\S+$/.test(mediaUrl)) {
    throw new Error("Give the photo or video as a public https:// address; Instagram fetches it from there.");
  }

  const caption = filled.caption;
  const { data: container } = await call(
    `${GRAPH}/${instagram.id}/media`,
    {
      method: "POST",
      form:
        config.action === "reel"
          ? { media_type: "REELS", video_url: mediaUrl, caption }
          : { image_url: mediaUrl, caption },
    },
    "Uploading to Instagram",
  );

  const creationId = String(container.id);

  // Instagram fetches and processes the file first; publishing before it's done fails.
  for (let i = 0; ; i++) {
    const { data } = await call(`${GRAPH}/${creationId}?fields=status_code`, {}, "Checking the upload");
    const status = String(data.status_code ?? "FINISHED");
    if (status === "FINISHED") {
      break;
    }

    if (status === "ERROR" || status === "EXPIRED") {
      throw new Error(
        `Instagram couldn't process the ${config.action === "reel" ? "video" : "photo"} (${status}). Check that the address is public and the file is in a supported format.`,
      );
    }

    if (i >= PROCESSING.tries) {
      throw new Error("Instagram is still processing the post after 5 minutes; it wasn't published.");
    }

    await sleep(PROCESSING.intervalMs, signal);
  }

  const { data: published } = await call(
    `${GRAPH}/${instagram.id}/media_publish`,
    {
      method: "POST",
      form: { creation_id: creationId },
    },
    "Publishing on Instagram",
  );
  const id = String(published.id);
  const { data: media } = await call(`${GRAPH}/${id}?fields=permalink`, {}, "Reading the new post");

  return {
    text: JSON.stringify(
      {
        id,
        url: media.permalink ?? null,
      },
      null,
      2,
    ),
    meta: { account: `@${instagram.username}`, id },
  };
}
