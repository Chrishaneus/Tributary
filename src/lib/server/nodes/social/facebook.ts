import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall, AccountCallError } from "#lib/server/accounts";
import { attachmentMeta, checkAttachmentSize, uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import { GRAPH, GRAPH_VIDEO, metaPage } from "#lib/server/nodes/social/meta.ts";
import type { MetaPage } from "#lib/server/nodes/social/types.ts";
import type { NetworkPolicy } from "#lib/server/security";
import type { FacebookConfig } from "#lib/common/types";

/** The request that posts a photo or video, with the message as its description. */
function uploadRequest(
  pageId: string,
  message: string,
  file: Attachment,
) {
  if (file.kind !== "image" && file.kind !== "video") {
    throw new Error(`Facebook posts take a photo or a video; "${file.name}" is neither.`);
  }

  const isPhoto = file.kind === "image";
  if (isPhoto) {
    checkAttachmentSize(file, "Facebook", 10);
  }

  const fields: Record<string, string> = message ? { [isPhoto ? "caption" : "description"]: message } : {};

  return {
    url: isPhoto ? `${GRAPH}/${pageId}/photos` : `${GRAPH_VIDEO}/${pageId}/videos`,
    init: { method: "POST", upload: uploadForm(fields, "source", file) },
  };
}

/** A Page's run, with its settings filled in. */
interface PageRun {
  page: MetaPage;
  filled: {
    message: string;
    link: string;
    postId: string;
    commentId: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}

async function readComments(
  {
    page,
    filled,
    signal,
    policy,
  }: PageRun,
  limit: number,
): Promise<TextResult> {
  const postId = filled.postId.trim();
  if (!postId) {
    throw new Error("Enter the post's id.");
  }

  const params = new URLSearchParams({
    fields: "id,message,from,created_time,comment_count",
    filter: "toplevel",
    limit: String(limit),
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
    replies: comment.comment_count ?? 0,
  }));

  return { text: JSON.stringify(comments, null, 2), meta: { page: page.name, comments: comments.length } };
}

/** Replies to a comment as the Page; given a post's id, comments on the post. */
async function replyToComment({
  page,
  filled,
  signal,
  policy,
}: PageRun): Promise<TextResult> {
  const commentId = filled.commentId.trim();
  const message = filled.message.trim();
  if (!commentId) {
    throw new Error("Enter the id of the comment to reply to.");
  }

  if (!message) {
    throw new Error("The reply is empty.");
  }

  try {
    const { data } = await accountCall({
      token: page.accessToken,
      url: `${GRAPH}/${encodeURIComponent(commentId)}/comments`,
      init: { method: "POST", form: { message } },
      policy,
      signal,
      what: "Replying to the comment",
    });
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
      meta: { page: page.name, id },
    };
  } catch (error) {
    if (error instanceof AccountCallError && error.status === 403) {
      throw new Error(
        `${error.message} An account connected before the app could reply to comments needs reconnecting under Settings.`,
        { cause: error },
      );
    }

    throw error;
  }
}

/** Posts to a Facebook Page, reads a post's comments, or replies to one. */
export async function runFacebook({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: FacebookConfig;
  filled: PageRun["filled"];
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const page = await metaPage(config.account, config.page);
  const run: PageRun = { page, filled, signal, policy };
  if (config.action === "comments") {
    return readComments(run, config.limit);
  }

  if (config.action === "reply") {
    return replyToComment(run);
  }

  const message = filled.message.trim();
  const link = filled.link.trim();
  if (
    !message &&
    !link &&
    !file
  ) {
    throw new Error("The post is empty: give it a message, a link or a file.");
  }

  if (link && file) {
    throw new Error("A post has a link or a file, not both.");
  }

  if (link && !/^https?:\/\/\S+$/.test(link)) {
    throw new Error("The link must be an http:// or https:// address.");
  }

  const { data } = await accountCall({
    token: page.accessToken,
    ...(file
      ? uploadRequest(page.id, message, file)
      : {
          url: `${GRAPH}/${page.id}/feed`,
          init: { method: "POST", form: { ...(message ? { message } : {}), ...(link ? { link } : {}) } },
        }),
    policy,
    signal,
    what: "Posting to the Page",
  });

  // A photo has an id of its own, besides its post's.
  const id = String(data.post_id ?? data.id);

  return {
    text: JSON.stringify(
      {
        id,
        url: `https://www.facebook.com/${id}`,
      },
      null,
      2,
    ),
    meta: { page: page.name, id, ...attachmentMeta(file) },
  };
}
