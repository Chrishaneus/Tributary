import type { TextResult } from "#lib/server/engine/types.ts";
import { accountCall } from "#lib/server/accounts";
import { attachmentMeta, checkAttachmentSize, uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import { GRAPH, GRAPH_VIDEO, metaPage } from "#lib/server/nodes/social/meta.ts";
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

/** Posts to a Facebook Page, or reads a post's comments. */
export async function runFacebook({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: FacebookConfig;
  filled: {
    message: string;
    link: string;
    postId: string;
  };
  file?: Attachment;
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
