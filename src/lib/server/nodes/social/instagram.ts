import type { InstagramConfig } from "#lib/common/types";
import { accountCall } from "#lib/server/accounts";
import { sleep } from "#lib/server/engine/sleep.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { attachmentMeta } from "#lib/server/nodes/files/attachment.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import { GRAPH, metaPage } from "#lib/server/nodes/social/meta.ts";
import type { InstagramAccount, NewPost } from "#lib/server/nodes/social/types.ts";
import type { NetworkPolicy } from "#lib/server/security";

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

/** The comments on a post. */
async function readComments(
  {
    call,
    username,
  }: InstagramAccount,
  mediaId: string,
  limit: number,
): Promise<TextResult> {
  if (!mediaId) {
    throw new Error("Enter the post's media id.");
  }

  const params = new URLSearchParams({
    fields: "id,text,username,timestamp,replies{id}",
    limit: String(limit),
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
    meta: { account: `@${username}`, comments: comments.length },
  };
}

async function replyToComment(
  {
    call,
    username,
  }: InstagramAccount,
  commentId: string,
  message: string,
): Promise<TextResult> {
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
    meta: { account: `@${username}`, id },
  };
}

/** Gives Instagram a photo or video, and returns the id of the post it makes from it, which isn't published yet. */
async function upload(
  {
    call,
    id,
    accessToken,
  }: InstagramAccount,
  {
    action,
    mediaUrl,
    caption,
    file,
  }: NewPost,
): Promise<string> {
  const { data: container } = await call(
    `${GRAPH}/${id}/media`,
    {
      method: "POST",
      form: { ...mediaFields(action, mediaUrl, file), caption },
    },
    "Uploading to Instagram",
  );
  if (file) {
    // The container's answer says where its video goes, which takes the token in a form of its own.
    await call(
      String(container.uri),
      {
        method: "POST",
        headers: { authorization: `OAuth ${accessToken}`, offset: "0", file_size: String(file.bytes.byteLength) },
        upload: file.bytes,
      },
      "Uploading the video to Instagram",
    );
  }

  return String(container.id);
}

/** Instagram fetches and processes the file first; publishing before it's done fails. */
async function waitUntilProcessed(
  { call }: InstagramAccount,
  creationId: string,
  {
    what,
    signal,
  }: {
    what: "video" | "photo";
    signal: AbortSignal;
  },
): Promise<void> {
  for (let i = 0; ; i++) {
    const { data } = await call(`${GRAPH}/${creationId}?fields=status_code`, {}, "Checking the upload");
    const status = String(data.status_code ?? "FINISHED");
    if (status === "FINISHED") {
      return;
    }

    if (status === "ERROR" || status === "EXPIRED") {
      throw new Error(
        `Instagram couldn't process the ${what} (${status}). Check that the address is public and the file is in a supported format.`,
      );
    }

    if (i >= PROCESSING.tries) {
      throw new Error("Instagram is still processing the post after 5 minutes; it wasn't published.");
    }

    await sleep(PROCESSING.intervalMs, signal);
  }
}

async function publish(
  account: InstagramAccount,
  post: NewPost,
  signal: AbortSignal,
): Promise<TextResult> {
  const { call, username } = account;
  if (!post.file && !/^https:\/\/\S+$/.test(post.mediaUrl)) {
    throw new Error("Give the photo or video as a public https:// address; Instagram fetches it from there.");
  }

  const creationId = await upload(account, post);

  await waitUntilProcessed(account, creationId, {
    what: post.action === "reel" ? "video" : "photo",
    signal,
  });

  const { data: published } = await call(
    `${GRAPH}/${account.id}/media_publish`,
    {
      method: "POST",
      form: { creation_id: creationId },
    },
    "Publishing on Instagram",
  );
  const id = String(published.id);
  // The post is out. Failing now would make it look as if it isn't, and running again would post it twice.
  const url = await call(`${GRAPH}/${id}?fields=permalink`, {}, "Reading the new post").then(
    ({ data }) => data.permalink ?? null,
    () => null,
  );

  return {
    text: JSON.stringify(
      {
        id,
        url,
      },
      null,
      2,
    ),
    meta: { account: `@${username}`, id, ...attachmentMeta(post.file) },
  };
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
  if (!page.instagram) {
    throw new Error(`The Page ${page.name} has no linked Instagram business or creator account.`);
  }

  const account: InstagramAccount = {
    ...page.instagram,
    accessToken: page.accessToken,
    call: (
      url,
      init,
      what,
    ) =>
      accountCall({
        token: page.accessToken,
        url,
        init,
        policy,
        signal,
        what,
      }),
  };

  if (config.action === "comments") {
    return readComments(account, filled.mediaId.trim(), config.limit);
  }

  if (config.action === "reply") {
    return replyToComment(account, filled.commentId.trim(), filled.caption.trim());
  }

  return publish(
    account,
    {
      action: config.action,
      mediaUrl: filled.mediaUrl.trim(),
      caption: filled.caption,
      file,
    },
    signal,
  );
}
