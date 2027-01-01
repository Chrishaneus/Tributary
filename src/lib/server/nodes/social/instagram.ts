import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall } from "#lib/server/accounts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { attachmentMeta } from "#lib/server/nodes/files/attachment.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import { GRAPH, metaPage } from "#lib/server/nodes/social/meta.ts";
import type { NetworkPolicy } from "#lib/server/security";
import type { InstagramConfig } from "#lib/common/types";

/** How often, and how long, to wait for Instagram to finish processing a post before publishing it. */
export const PROCESSING = { intervalMs: 5000, tries: 60 };

/** What a new post is made from: an address that Instagram fetches, or a video that's uploaded next. */
function mediaFields(
  action: InstagramConfig["action"],
  url: string,
  file: Attachment | undefined,
): Record<string, string> {
  if (action !== "reel") {
    return { image_url: url };
  }

  return { media_type: "REELS", ...(file ? { upload_type: "resumable" } : { video_url: url }) };
}

/** Publishes a photo or a reel on an Instagram account linked to a Page, reads a post's comments, or replies to one. */
export async function runInstagram({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: InstagramConfig;
  filled: {
    mediaUrl: string;
    caption: string;
    mediaId: string;
    commentId: string;
  };
  /** A reel's video from the files folder; without one, Instagram fetches mediaUrl. */
  file?: Attachment;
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
      fields: "id,text,username,timestamp,replies{id}",
      limit: String(config.limit),
    });
    const { data } = await call(`${GRAPH}/${encodeURIComponent(mediaId)}/comments?${params}`, {}, "Reading comments");
    const comments = ((data.data as Record<string, unknown>[]) ?? []).map((comment) => ({
      id: comment.id,
      text: comment.text,
      username: comment.username,
      createdAt: comment.timestamp,
      replies: (comment.replies as { data?: unknown[] } | undefined)?.data?.length ?? 0,
    }));

    return {
      text: JSON.stringify(comments, null, 2),
      meta: { account: `@${instagram.username}`, comments: comments.length },
    };
  }

  if (config.action === "reply") {
    const commentId = filled.commentId.trim();
    const message = filled.caption.trim();
    if (!commentId) {
      throw new Error("Enter the id of the comment to reply to.");
    }

    if (!message) {
      throw new Error("The reply is empty.");
    }

    const { data } = await call(
      `${GRAPH}/${encodeURIComponent(commentId)}/replies`,
      {
        method: "POST",
        form: { message },
      },
      "Replying to the comment",
    );
    const id = String(data.id);

    return {
      text: JSON.stringify(
        {
          id,
          replyTo: commentId,
        },
        null,
        2,
      ),
      meta: { account: `@${instagram.username}`, id },
    };
  }

  const mediaUrl = filled.mediaUrl.trim();
  if (!file && !/^https:\/\/\S+$/.test(mediaUrl)) {
    throw new Error("Give the photo or video as a public https:// address; Instagram fetches it from there.");
  }

  const caption = filled.caption;
  const { data: container } = await call(
    `${GRAPH}/${instagram.id}/media`,
    {
      method: "POST",
      form: { ...mediaFields(config.action, mediaUrl, file), caption },
    },
    "Uploading to Instagram",
  );

  const creationId = String(container.id);
  if (file) {
    // The container's answer says where its video goes, which takes the token in a form of its own.
    await call(
      String(container.uri),
      {
        method: "POST",
        headers: { authorization: `OAuth ${page.accessToken}`, offset: "0", file_size: String(file.bytes.byteLength) },
        upload: file.bytes,
      },
      "Uploading the video to Instagram",
    );
  }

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
    meta: { account: `@${instagram.username}`, id, ...attachmentMeta(file) },
  };
}
