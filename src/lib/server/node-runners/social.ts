// Runs the social networks' nodes.
import type {
  FacebookConfig,
  InstagramConfig,
  LinkedInConfig,
  RedditConfig,
  TikTokConfig,
  XConfig,
} from "#lib/common/types";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { isAddress } from "#lib/common/validation/setting-checks.ts";
import { optionalAttachment } from "#lib/server/nodes/files/attachment.ts";
import { networkPolicy } from "#lib/server/security";
import {
  runFacebook,
  runInstagram,
  runLinkedIn,
  runReddit,
  runTikTok,
  runX,
} from "#lib/server/nodes/social";

/** A video from the files folder, to upload. One with an address is left to the network to fetch. */
const localVideo = async (
  place: string,
  signal: AbortSignal,
) => (isAddress(place) ? undefined : optionalAttachment(place, signal, networkPolicy()));

async function runFacebookNode(
  config: FacebookConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = {
    message: fill(config.message),
    link: fill(config.link),
    postId: fill(config.postId),
    commentId: fill(config.commentId),
  };
  const result = await runFacebook({
    config,
    filled,
    file: config.action === "post" ? await optionalAttachment(fill(config.file), signal, networkPolicy()) : undefined,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runInstagramNode(
  config: InstagramConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = {
    mediaUrl: fill(config.mediaUrl),
    caption: fill(config.caption),
    mediaId: fill(config.mediaId),
    commentId: fill(config.commentId),
  };
  const result = await runInstagram({
    config,
    filled,
    file: config.action === "reel" ? await localVideo(filled.mediaUrl, signal) : undefined,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runRedditNode(
  config: RedditConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = {
    title: fill(config.title),
    text: fill(config.text),
    url: fill(config.url),
    thingId: fill(config.thingId),
  };

  const result = await runReddit({
    config,
    filled,
    file:
      config.action === "post" && config.kind === "image"
        ? await optionalAttachment(fill(config.file), signal, networkPolicy())
        : undefined,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runLinkedInNode(
  config: LinkedInConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runLinkedIn({
    config,
    filled: { text: fill(config.text), replyTo: fill(config.replyTo) },
    file: config.action === "post" ? await optionalAttachment(fill(config.file), signal, networkPolicy()) : undefined,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runTikTokNode(
  config: TikTokConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runTikTok({
    config,
    filled: { videoUrl: fill(config.videoUrl), title: fill(config.title) },
    file: await localVideo(fill(config.videoUrl), signal),
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runXNode(
  config: XConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runX({
    config,
    filled: { text: fill(config.text), replyTo: fill(config.replyTo) },
    file:
      config.action === "mentions" ? undefined : await optionalAttachment(fill(config.file), signal, networkPolicy()),
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

export const socialRunners: RunnersOf<"facebook" | "instagram" | "x" | "reddit" | "linkedin" | "tiktok"> = {
  facebook: runFacebookNode,
  instagram: runInstagramNode,
  x: runXNode,
  reddit: runRedditNode,
  linkedin: runLinkedInNode,
  tiktok: runTikTokNode,
};
