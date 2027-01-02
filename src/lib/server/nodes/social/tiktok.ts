import type { TikTokConfig } from "#lib/common/types";
import { AccountCallError, accountCall } from "#lib/server/accounts";
import { sleep } from "#lib/server/engine/sleep.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import type { TikTokCall } from "#lib/server/nodes/social/types.ts";
import { guardedFetch, type NetworkPolicy } from "#lib/server/security";

const API = "https://open.tiktokapis.com/v2/post/publish";

/** How often, and how long, to check whether TikTok has published the video. */
export const PUBLISHING = { intervalMs: 5000, tries: 60 };

const PRIVACY_NAMES: Record<string, string> = {
  SELF_ONLY: "only me",
  MUTUAL_FOLLOW_FRIENDS: "friends",
  FOLLOWER_OF_CREATOR: "followers",
  PUBLIC_TO_EVERYONE: "everyone",
};

/** TikTok answers 200 with error.code "ok" on success; anything else is a failure. */
function checkError(
  data: Record<string, unknown>,
  what: string,
) {
  const error = data.error as
    | {
        code?: string;
        message?: string;
      }
    | undefined;
  if (!error || error.code === "ok") {
    return;
  }

  if (error.code === "unaudited_client_can_only_post_to_private_accounts") {
    throw new Error(
      `${what} failed: until TikTok has reviewed the app, it can only post privately. Choose "Only me", or have the app reviewed.`,
    );
  }

  if (error.code === "url_ownership_unverified") {
    throw new Error(
      `${what} failed: TikTok only fetches videos from domains verified for the app. Verify the video's domain in the TikTok app's settings.`,
    );
  }

  throw new Error(`${what} failed: ${error.message || error.code}.`);
}

const caller =
  (
    token: string,
    signal: AbortSignal,
    policy: NetworkPolicy,
  ): TikTokCall =>
  async (
    path,
    json,
    what,
  ) => {
    try {
      const { data } = await accountCall({
        token,
        url: `${API}/${path}`,
        init: { method: "POST", json, headers: { "content-type": "application/json; charset=UTF-8" } },
        policy,
        signal,
        what,
      });

      checkError(data, what);
      return (data.data as Record<string, unknown>) ?? {};
    } catch (error) {
      // A failed request carries TikTok's error code in its body: explain the ones with a known fix.
      const code =
        error instanceof AccountCallError ? (error.data.error as { code?: string } | undefined)?.code : undefined;
      if (code === "unaudited_client_can_only_post_to_private_accounts" || code === "url_ownership_unverified") {
        checkError((error as AccountCallError).data, what);
      }

      throw error;
    }
  };

/** Throws when this creator can't post with the node's privacy level right now. */
async function checkPrivacy(
  config: TikTokConfig,
  accountName: string,
  call: TikTokCall,
): Promise<void> {
  const creator = await call("creator_info/query/", {}, "Checking the account");
  const allowed = (creator.privacy_level_options as string[] | undefined) ?? [];
  if (allowed.length && !allowed.includes(config.privacy)) {
    throw new Error(
      `${accountName} can't post for "${PRIVACY_NAMES[config.privacy]}" right now; TikTok allows: ${allowed.map((privacy) => PRIVACY_NAMES[privacy] ?? privacy).join(", ")}.`,
    );
  }
}

/** Asks TikTok to post the video. Returns the post's id, to follow it by, and where an uploaded video goes. */
async function startPost({
  config,
  title,
  source,
  call,
}: {
  config: TikTokConfig;
  title: string;
  source: Record<string, string | number>;
  call: TikTokCall;
}): Promise<{
  publishId: string;
  uploadUrl: string;
}> {
  const init = await call(
    "video/init/",
    {
      post_info: {
        title,
        privacy_level: config.privacy,
        disable_comment: config.disableComment,
        disable_duet: false,
        disable_stitch: false,
        brand_content_toggle: false,
        brand_organic_toggle: false,
      },
      source_info: source,
    },
    "Posting the video",
  );
  return { publishId: String(init.publish_id), uploadUrl: String(init.upload_url) };
}

/** Uploads the video in one part, which TikTok allows up to 64 MB. The address itself is the permission. */
async function uploadVideo({
  file,
  uploadUrl,
  signal,
  policy,
}: {
  file: Attachment;
  uploadUrl: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<void> {
  const size = file.bytes.byteLength;
  const response = await guardedFetch(
    uploadUrl,
    {
      method: "PUT",
      headers: { "content-type": file.type, "content-range": `bytes 0-${size - 1}/${size}` },
      body: file.bytes,
      signal,
    },
    policy,
  );

  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`Uploading the video to TikTok failed (${response.status}).`);
  }
}

/** Waits while TikTok downloads, processes and publishes the video. */
async function waitUntilPublished({
  publishId,
  config,
  accountName,
  call,
  signal,
}: {
  publishId: string;
  config: TikTokConfig;
  accountName: string;
  call: TikTokCall;
  signal: AbortSignal;
}): Promise<TextResult> {
  let state = "UNKNOWN";
  for (let i = 0; ; i++) {
    // The video is with TikTok already, so a check that fails is tried again rather than failing the post.
    const status = await call("status/fetch/", { publish_id: publishId }, "Checking the post").catch(() => null);

    signal.throwIfAborted();
    state = String(status?.status ?? state);
    if (status && state === "PUBLISH_COMPLETE") {
      const ids = (status.publicaly_available_post_id as (string | number)[] | undefined) ?? [];
      return {
        text: JSON.stringify(
          {
            publishId,
            status: state,
            postIds: ids.map(String),
          },
          null,
          2,
        ),
        meta: { account: accountName, publishId, privacy: config.privacy },
      };
    }

    if (status && state === "FAILED") {
      throw new Error(`TikTok couldn't publish the video: ${String(status.fail_reason ?? "no reason given")}.`);
    }

    if (i >= PUBLISHING.tries) {
      return {
        text: JSON.stringify(
          {
            publishId,
            status: state,
            postIds: [],
          },
          null,
          2,
        ),
        meta: {
          account: accountName,
          publishId,
          note: "TikTok didn't say within 5 minutes that it's published; check the account.",
        },
      };
    }

    await sleep(PUBLISHING.intervalMs, signal);
  }
}

/** Posts a video to TikTok, from the files folder or a public address. */
export async function runTikTok({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: TikTokConfig;
  filled: {
    videoUrl: string;
    title: string;
  };
  /** A video from the files folder; without one, TikTok fetches videoUrl. */
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const { account, token } = await accountFor({
    key: config.account,
    provider: "tiktok",
    policy,
    signal,
  });
  const videoUrl = filled.videoUrl.trim();
  if (file && !["video/mp4", "video/quicktime", "video/webm"].includes(file.type)) {
    throw new Error(`TikTok takes MP4, MOV and WebM videos; "${file.name}" isn't one.`);
  }

  if (!file && !/^https:\/\/\S+$/.test(videoUrl)) {
    throw new Error("Give the video as a public https:// address; TikTok fetches it from there.");
  }

  const call = caller(token, signal, policy);

  await checkPrivacy(config, account.name, call);

  const size = file?.bytes.byteLength ?? 0;
  const { publishId, uploadUrl } = await startPost({
    config,
    title: filled.title,
    source: file
      ? { source: "FILE_UPLOAD", video_size: size, chunk_size: size, total_chunk_count: 1 }
      : { source: "PULL_FROM_URL", video_url: videoUrl },
    call,
  });
  if (file) {
    await uploadVideo({
      file,
      uploadUrl,
      signal,
      policy,
    });
  }

  return waitUntilPublished({
    publishId,
    config,
    accountName: account.name,
    call,
    signal,
  });
}
