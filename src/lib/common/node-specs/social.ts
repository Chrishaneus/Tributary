// The social networks.
import type {
  FacebookConfig,
  InstagramConfig,
  LinkedInConfig,
  RedditConfig,
  TikTokConfig,
  XConfig,
} from "#lib/common/types.ts";
import type { SpecsOf } from "#lib/common/node-specs/types.ts";
import {
  wholeNumberInRange,
  required,
  templated,
  tooLong,
  type Report,
} from "#lib/common/validation/setting-checks.ts";

/** Instagram's caption length limit. */
const INSTAGRAM_CAPTION_LIMIT = 2200;

/** TikTok's limit on a video's title, which it shows as the caption. */
const TIKTOK_CAPTION_LIMIT = 2200;

/** Reddit's limit on a post's title. */
const REDDIT_TITLE_LIMIT = 300;

/** LinkedIn's limit on a post's text. */
const LINKEDIN_POST_LIMIT = 3000;

/** X's post length limit without Premium. */
const X_POST_LIMIT = 280;

const SUBREDDIT = /^\w{2,21}$/;

/** A company page's id: the number, or its full urn:li:organization:… form. */
const LINKEDIN_ORGANIZATION = /^(urn:li:organization:)?\d+$/;

function checkFacebook(config: FacebookConfig, at: Report): void {
  if (!config.account) {
    at("error", "Choose the Facebook account to use (connect one under Settings).");
  } else if (!config.page) {
    at("error", "Choose the Page.");
  }

  if (config.action === "post" && !config.message.trim() && !config.link.trim()) {
    at("error", "Enter the post's message or a link.");
  }

  if (config.action === "comments") {
    required(config.postId, "Enter the post's id.", at);
    if (!wholeNumberInRange(config.limit, 1, 100)) {
      at("error", "Read between 1 and 100 comments.");
    }
  }
}

function checkInstagram(config: InstagramConfig, at: Report): void {
  if (!config.account) {
    at("error", "Choose the Facebook account the Instagram account is linked through.");
  } else if (!config.page) {
    at("error", "Choose the Instagram account.");
  }
  if (config.action !== "comments") {
    const url = config.mediaUrl.trim();
    if (!url) {
      at("error", `Enter the ${config.action === "reel" ? "video" : "photo"}'s public address.`);
    } else if (!templated(url) && !/^https:\/\/\S+$/.test(url)) {
      at("error", "Instagram fetches the file itself, so give a public https:// address.");
    }

    if ([...config.caption].length > INSTAGRAM_CAPTION_LIMIT) {
      at("error", `Captions can be at most ${INSTAGRAM_CAPTION_LIMIT} characters.`);
    }
  } else {
    required(config.mediaId, "Enter the post's media id.", at);
    if (!wholeNumberInRange(config.limit, 1, 50)) {
      at("error", "Read between 1 and 50 comments.");
    }
  }
}

function checkReddit(config: RedditConfig, at: Report): void {
  if (!config.account) at("error", "Choose the Reddit account to use (connect one under Settings).");
  const subreddit = config.subreddit.trim().replace(/^\/?r\//, "");
  if (config.action !== "comment" && !SUBREDDIT.test(subreddit)) {
    at("error", "Enter the subreddit's name, such as webdev.");
  }

  if (config.action === "post") {
    if (!config.title.trim()) {
      at("error", "Enter the post's title.");
    } else if (tooLong(config.title, REDDIT_TITLE_LIMIT)) {
      at("error", `Titles can be at most ${REDDIT_TITLE_LIMIT} characters.`);
    }
    if (config.kind === "link" && !config.url.trim()) at("error", "Enter the link's address.");
  }

  if (config.action === "comment") {
    required(config.thingId, "Enter the post (t3_…) or comment (t1_…) to reply to.", at);
    required(config.text, "Enter the comment.", at);
  }

  if (config.action === "new" && !wholeNumberInRange(config.limit, 1, 100)) {
    at("error", "Read between 1 and 100 posts.");
  }
}

function checkLinkedIn(config: LinkedInConfig, at: Report): void {
  if (!config.account) at("error", "Choose the LinkedIn account to use (connect one under Settings).");

  if (!config.text.trim()) {
    at("error", "Enter the post's text.");
  } else if (tooLong(config.text, LINKEDIN_POST_LIMIT)) {
    at("error", `LinkedIn posts can be at most ${LINKEDIN_POST_LIMIT} characters.`);
  }

  if (config.author === "organization") {
    if (!LINKEDIN_ORGANIZATION.test(config.organizationId.trim())) {
      at("error", "Enter the company page's organization id (the number in its admin address).");
    }
    if (config.visibility === "CONNECTIONS") at("error", "Company page posts can only be public.");
  }
}

function checkTikTok(config: TikTokConfig, at: Report): void {
  if (!config.account) at("error", "Choose the TikTok account to use (connect one under Settings).");
  const url = config.videoUrl.trim();
  if (!url) {
    at("error", "Enter the video's public address.");
  } else if (!templated(url) && !/^https:\/\/\S+$/.test(url)) {
    at("error", "TikTok fetches the video itself, so give a public https:// address.");
  }

  if (tooLong(config.title, TIKTOK_CAPTION_LIMIT)) {
    at("error", `Captions can be at most ${TIKTOK_CAPTION_LIMIT} characters.`);
  }

  if (config.privacy !== "SELF_ONLY") {
    at("warning", 'Until TikTok has reviewed the app, only "Only me" works; other choices are refused.');
  }
}

function checkX(config: XConfig, at: Report): void {
  if (!config.account) at("error", "Choose the X account to use (connect one under Settings).");

  if (config.action !== "mentions") {
    if (!config.text.trim()) {
      at("error", "Enter the post's text.");
    } else if (tooLong(config.text, X_POST_LIMIT)) {
      at("warning", `Posts over ${X_POST_LIMIT} characters need X Premium.`);
    }
  }

  if (config.action === "reply" && !config.replyTo.trim()) {
    at("error", "Enter the post to reply to (its id or address).");
  }

  if (config.action === "mentions" && !wholeNumberInRange(config.maxResults, 5, 100)) {
    at("error", "Read between 5 and 100 mentions.");
  }
}

export const socialSpecs: SpecsOf<"facebook" | "instagram" | "x" | "reddit" | "linkedin" | "tiktok"> = {
  facebook: {
    templated: ["message", "link", "postId"],
    choices: { action: ["post", "comments"] },
    check: checkFacebook,
  },
  instagram: {
    templated: ["mediaUrl", "caption", "mediaId"],
    choices: { action: ["image", "reel", "comments"] },
    check: checkInstagram,
  },
  x: {
    templated: ["text", "replyTo"],
    choices: { action: ["post", "reply", "mentions"] },
    check: checkX,
  },
  reddit: {
    templated: ["title", "text", "url", "thingId"],
    choices: { action: ["post", "comment", "new"], kind: ["self", "link"] },
    check: checkReddit,
  },
  linkedin: {
    templated: ["text"],
    choices: { author: ["person", "organization"], visibility: ["PUBLIC", "CONNECTIONS"] },
    check: checkLinkedIn,
  },
  tiktok: {
    templated: ["videoUrl", "title"],
    choices: { privacy: ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"] },
    check: checkTikTok,
  },
};
