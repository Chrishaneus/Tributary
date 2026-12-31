// Runs the social networks' nodes.
import type {
  FacebookConfig,
  InstagramConfig,
  LinkedInConfig,
  RedditConfig,
  TikTokConfig,
  XConfig,
} from "#lib/common/types.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import { runFacebook } from "#lib/server/nodes/social/facebook.ts";
import { runInstagram } from "#lib/server/nodes/social/instagram.ts";
import { runLinkedIn } from "#lib/server/nodes/social/linkedin.ts";
import { runReddit } from "#lib/server/nodes/social/reddit.ts";
import { runTikTok } from "#lib/server/nodes/social/tiktok.ts";
import { runX } from "#lib/server/nodes/social/x.ts";

async function runFacebookNode(
  config: FacebookConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = { message: fill(config.message), link: fill(config.link), postId: fill(config.postId) };
  const result = await runFacebook({
    config,
    filled,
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
  const filled = { mediaUrl: fill(config.mediaUrl), caption: fill(config.caption), mediaId: fill(config.mediaId) };
  const result = await runInstagram({
    config,
    filled,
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
    filled: { text: fill(config.text) },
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
