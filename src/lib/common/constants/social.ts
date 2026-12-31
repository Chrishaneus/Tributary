/** Instagram's caption length limit. */
export const INSTAGRAM_CAPTION_LIMIT = 2200;

/** TikTok's limit on a video's title, which it shows as the caption. */
export const TIKTOK_CAPTION_LIMIT = 2200;

/** Reddit's limit on a post's title. */
export const REDDIT_TITLE_LIMIT = 300;

/** LinkedIn's limit on a post's text. */
export const LINKEDIN_POST_LIMIT = 3000;

/** X's post length limit without Premium. */
export const X_POST_LIMIT = 280;

export const SUBREDDIT = /^\w{2,21}$/;

/** A company page's id: the number, or its full urn:li:organization:… form. */
export const LINKEDIN_ORGANIZATION = /^(urn:li:organization:)?\d+$/;
