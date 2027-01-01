// Uploads an image or video to X, for a post. Checked against X's API v2 documentation in January 2027.
import { AccountCallError, accountCall } from "#lib/server/accounts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { checkAttachmentSize, uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import type { NetworkPolicy } from "#lib/server/security";

const API = "https://api.x.com/2/media/upload";
/** X takes up to 8 MB at a time. */
const PART_BYTES = 4 * 1024 * 1024;
/** How long X may take to process a video. */
const MAX_WAIT_MS = 5 * 60_000;

interface ProcessingInfo {
  state: "pending" | "in_progress" | "succeeded" | "failed";
  check_after_secs?: number;
  error?: { message?: string };
}

interface UploadedMedia {
  id: string;
  processing_info?: ProcessingInfo;
}

type Call = (path: string, init: Parameters<typeof accountCall>[0]["init"]) => Promise<UploadedMedia>;

async function uploadVideo(
  file: Attachment,
  call: Call,
  signal: AbortSignal,
): Promise<string> {
  const { id } = await call("/initialize", {
    method: "POST",
    json: { media_type: file.type, total_bytes: file.bytes.byteLength, media_category: "tweet_video" },
  });

  for (let start = 0, index = 0; start < file.bytes.byteLength; start += PART_BYTES, index++) {
    const part = { ...file, bytes: file.bytes.subarray(start, start + PART_BYTES) };

    await call(`/${id}/append`, {
      method: "POST",
      upload: uploadForm({ segment_index: String(index) }, "media", part),
    });
  }

  let { processing_info: processing } = await call(`/${id}/finalize`, { method: "POST" });
  let waited = 0;
  while (processing && processing.state !== "succeeded") {
    if (processing.state === "failed") {
      throw new Error(`X couldn't process the video: ${processing.error?.message ?? "no reason given"}.`);
    }

    if (waited >= MAX_WAIT_MS) {
      throw new Error("X is still processing the video after 5 minutes; nothing was posted.");
    }

    const pause = (processing.check_after_secs ?? 5) * 1000;

    await sleep(pause, signal);
    waited += pause;
    ({ processing_info: processing } = await call(`?command=STATUS&media_id=${id}`, {}));
  }

  return id;
}

/** Uploads a file; returns the media id to post it with. */
export async function uploadToX({
  file,
  token,
  signal,
  policy,
}: {
  file: Attachment;
  token: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<string> {
  const call: Call = async (
    path,
    init,
  ) => {
    try {
      const { data } = await accountCall({
        token,
        url: `${API}${path}`,
        init,
        policy,
        signal,
        what: "Uploading the file",
      });

      return (data.data ?? {}) as UploadedMedia;
    } catch (error) {
      if (error instanceof AccountCallError && error.status === 403) {
        throw new AccountCallError(
          `${error.message} An account connected before the app could upload files needs reconnecting under Settings.`,
          error.status,
          error.data,
        );
      }

      throw error;
    }
  };

  if (file.type === "video/mp4" || file.type === "video/quicktime") {
    return uploadVideo(file, call, signal);
  }

  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
    throw new Error(`X posts take JPEG, PNG, WebP and GIF images, and MP4 videos; "${file.name}" is neither.`);
  }

  const isGif = file.type === "image/gif";

  checkAttachmentSize(file, "X", isGif ? 15 : 5);

  const { id } = await call("", {
    method: "POST",
    upload: uploadForm({ media_category: isGif ? "tweet_gif" : "tweet_image" }, "media", file),
  });

  return id;
}
