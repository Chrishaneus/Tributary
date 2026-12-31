import type { TextResult } from "#lib/server/engine/types.ts";
import { AccountCallError, accountCall } from "#lib/server/accounts/connect.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import type { NetPolicy } from "#lib/server/security/network-guard.ts";
import type { TikTokConfig } from "#lib/common/types.ts";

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
function checkError(data: Record<string, unknown>, what: string) {
  const error = data.error as
    | {
        code?: string;
        message?: string;
      }
    | undefined;
  if (!error || error.code === "ok") return;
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

/** Posts a video to TikTok from a public address. */
export async function runTikTok(
  c: TikTokConfig,
  filled: {
    videoUrl: string;
    title: string;
  },
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<TextResult> {
  const { account, token } = await accountFor(c.account, "tiktok", policy, signal);
  const videoUrl = filled.videoUrl.trim();
  if (!/^https:\/\/\S+$/.test(videoUrl)) {
    throw new Error("Give the video as a public https:// address; TikTok fetches it from there.");
  }
  const call = async (path: string, json: unknown, what: string) => {
    try {
      const { data } = await accountCall(
        token,
        `${API}/${path}`,
        { method: "POST", json, headers: { "content-type": "application/json; charset=UTF-8" } },
        policy,
        signal,
        what,
      );
      checkError(data, what);
      return (data.data as Record<string, unknown>) ?? {};
    } catch (err) {
      // A failed request carries TikTok's error code in its body: explain the ones with a known fix.
      const code =
        err instanceof AccountCallError ? (err.data.error as { code?: string } | undefined)?.code : undefined;
      if (code === "unaudited_client_can_only_post_to_private_accounts" || code === "url_ownership_unverified") {
        checkError((err as AccountCallError).data, what);
      }
      throw err;
    }
  };

  // The privacy levels this creator can post with right now.
  const creator = await call("creator_info/query/", {}, "Checking the account");
  const allowed = (creator.privacy_level_options as string[] | undefined) ?? [];
  if (allowed.length && !allowed.includes(c.privacy)) {
    throw new Error(
      `${account.name} can't post for "${PRIVACY_NAMES[c.privacy]}" right now; TikTok allows: ${allowed.map((p) => PRIVACY_NAMES[p] ?? p).join(", ")}.`,
    );
  }

  const init = await call(
    "video/init/",
    {
      post_info: {
        title: filled.title,
        privacy_level: c.privacy,
        disable_comment: c.disableComment,
        disable_duet: false,
        disable_stitch: false,
        brand_content_toggle: false,
        brand_organic_toggle: false,
      },
      source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
    },
    "Posting the video",
  );
  const publishId = String(init.publish_id);

  // TikTok downloads and processes the video, then publishes it.
  for (let i = 0; ; i++) {
    const status = await call("status/fetch/", { publish_id: publishId }, "Checking the post");
    const state = String(status.status);
    if (state === "PUBLISH_COMPLETE") {
      const ids = (status.publicaly_available_post_id as (string | number)[] | undefined) ?? [];
      return {
        text: JSON.stringify({ publishId, status: state, postIds: ids.map(String) }, null, 2),
        meta: { account: account.name, publishId, privacy: c.privacy },
      };
    }
    if (state === "FAILED") {
      throw new Error(`TikTok couldn't publish the video: ${String(status.fail_reason ?? "no reason given")}.`);
    }
    if (i >= PUBLISHING.tries) {
      return {
        text: JSON.stringify({ publishId, status: state, postIds: [] }, null, 2),
        meta: { account: account.name, publishId, note: "Still processing after 5 minutes; check the account." },
      };
    }
    await sleep(PUBLISHING.intervalMs, signal);
  }
}
