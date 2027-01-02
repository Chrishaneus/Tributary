// The social networks.
import {
  INSTAGRAM_CAPTION_LIMIT,
  TIKTOK_CAPTION_LIMIT,
  REDDIT_TITLE_LIMIT,
  LINKEDIN_POST_LIMIT,
  X_POST_LIMIT,
  SUBREDDIT,
  LINKEDIN_ORGANIZATION,
} from "#lib/common/constants";
import type { SpecsOf } from "#lib/common/nodes/specs/types.ts";
import type {
  FacebookConfig,
  InstagramConfig,
  LinkedInConfig,
  RedditConfig,
  TikTokConfig,
  XConfig,
  Report,
} from "#lib/common/types";
import {
  checkAttachment,
  filled,
  wholeNumberInRange,
  required,
  templated,
  tooLong,
} from "#lib/common/validation/setting-checks.ts";

function checkFacebook(
  config: FacebookConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the Facebook account to use (connect one under Settings).");
  } else if (!config.page) {
    at("error", "Choose the Page.");
  }

  if (
    config.action === "post" &&
    !filled(config.message) &&
    !filled(config.link) &&
    !filled(config.file)
  ) {
    at("error", "Enter the post's message, a link or a file.");
  }

  if (config.action === "post") {
    checkAttachment(config.file, at);
    if (filled(config.link) && filled(config.file)) {
      at("error", "A post has a link or a file, not both.");
    }
  }

  if (config.action === "comments") {
    required(config.postId, "Enter the post's id.", at);
    if (!wholeNumberInRange(config.limit, 1, 100)) {
      at("error", "Read between 1 and 100 comments.");
    }
  }

  if (config.action === "reply") {
    required(config.commentId, "Enter the id of the comment to reply to.", at);
    required(config.message, "Enter the reply.", at);
  }
}

/** Checks a video that's uploaded from the files folder, or fetched by the network from its address. */
function checkVideo(
  value: string,
  at: Report,
): void {
  if (/^http:/i.test(value)) {
    at("error", "The video's address must start with https://.");
  }

  checkAttachment(value, at);
}

function checkInstagram(
  config: InstagramConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the Facebook account the Instagram account is linked through.");
  } else if (!config.page) {
    at("error", "Choose the Instagram account.");
  }

  if (config.action === "reply") {
    required(config.commentId, "Enter the id of the comment to reply to.", at);
    required(config.caption, "Enter the reply.", at);
  } else if (config.action !== "comments") {
    const url = config.mediaUrl.trim();
    if (!url) {
      at(
        "error",
        config.action === "reel" ? "Enter the video's address or path." : "Enter the photo's public address.",
      );
    } else if (config.action === "reel") {
      checkVideo(url, at);
    } else if (!templated(url) && !/^https:\/\/\S+$/.test(url)) {
      at("error", "Instagram fetches photos itself, so give a public https:// address.");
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

function checkReddit(
  config: RedditConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the Reddit account to use (connect one under Settings).");
  }

  const subreddit = config.subreddit.trim().replace(/^\/?r\//, "");
  if (
    (config.action === "post" || config.action === "new") &&
    !SUBREDDIT.test(subreddit)
  ) {
    at("error", "Enter the subreddit's name, such as webdev.");
  }

  if (config.action === "post") {
    if (!config.title.trim()) {
      at("error", "Enter the post's title.");
    } else if (tooLong(config.title, REDDIT_TITLE_LIMIT)) {
      at("error", `Titles can be at most ${REDDIT_TITLE_LIMIT} characters.`);
    }

    if (config.kind === "link" && !config.url.trim()) {
      at("error", "Enter the link's address.");
    }

    if (config.kind === "image") {
      required(config.file, "Enter the picture's path or address.", at);
      checkAttachment(config.file, at);
    }
  }

  if (config.action === "comment") {
    required(config.thingId, "Enter the post (t3_…) or comment (t1_…) to reply to.", at);
    required(config.text, "Enter the comment.", at);
  }

  if (config.action === "new" && !wholeNumberInRange(config.limit, 1, 100)) {
    at("error", "Read between 1 and 100 posts.");
  }

  if (config.action === "comments") {
    required(config.thingId, "Enter the post (t3_…, or its address) whose comments to read.", at);
    if (!wholeNumberInRange(config.limit, 1, 100)) {
      at("error", "Read between 1 and 100 comments.");
    }
  }
}

function checkLinkedIn(
  config: LinkedInConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the LinkedIn account to use (connect one under Settings).");
  }

  if (config.author === "organization" && !LINKEDIN_ORGANIZATION.test(config.organizationId.trim())) {
    at("error", "Enter the company page's organization id (the number in its admin address).");
  }

  if (config.action === "comment") {
    required(config.replyTo, "Enter the post or comment to answer (its address or URN).", at);
    required(config.text, "Enter the comment.", at);
  } else {
    checkLinkedInPost(config, at);
  }
}

function checkLinkedInPost(
  config: LinkedInConfig,
  at: Report,
): void {
  checkAttachment(config.file, at);
  if (!config.text.trim()) {
    at("error", "Enter the post's text.");
  } else if (tooLong(config.text, LINKEDIN_POST_LIMIT)) {
    at("error", `LinkedIn posts can be at most ${LINKEDIN_POST_LIMIT} characters.`);
  }

  if (config.author === "organization" && config.visibility === "CONNECTIONS") {
    at("error", "Company page posts can only be public.");
  }
}

function checkTikTok(
  config: TikTokConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the TikTok account to use (connect one under Settings).");
  }

  const url = config.videoUrl.trim();
  if (!url) {
    at("error", "Enter the video's path or address.");
  }

  checkVideo(url, at);

  if (tooLong(config.title, TIKTOK_CAPTION_LIMIT)) {
    at("error", `Captions can be at most ${TIKTOK_CAPTION_LIMIT} characters.`);
  }

  if (config.privacy !== "SELF_ONLY") {
    at("warning", 'Until TikTok has reviewed the app, only "Only me" works; other choices are refused.');
  }
}

function checkX(
  config: XConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the X account to use (connect one under Settings).");
  }

  if (config.action !== "mentions") {
    checkAttachment(config.file, at);
    if (!filled(config.text) && !filled(config.file)) {
      at("error", "Enter the post's text, or a file.");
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
    templated: ["message", "link", "file", "postId", "commentId"],
    choices: { action: ["post", "comments", "reply"] },
    check: checkFacebook,
  },
  instagram: {
    templated: ["mediaUrl", "caption", "mediaId", "commentId"],
    choices: { action: ["image", "reel", "comments", "reply"] },
    check: checkInstagram,
  },
  x: {
    templated: ["text", "file", "replyTo"],
    choices: { action: ["post", "reply", "mentions"] },
    check: checkX,
  },
  reddit: {
    templated: ["title", "text", "url", "file", "thingId"],
    choices: { action: ["post", "comment", "new", "comments"], kind: ["self", "link", "image"] },
    check: checkReddit,
  },
  linkedin: {
    templated: ["text", "file", "replyTo"],
    choices: { action: ["post", "comment"], author: ["person", "organization"], visibility: ["PUBLIC", "CONNECTIONS"] },
    check: checkLinkedIn,
  },
  tiktok: {
    templated: ["videoUrl", "title"],
    choices: { privacy: ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"] },
    check: checkTikTok,
  },
};
