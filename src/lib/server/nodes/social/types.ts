import type { NetworkPolicy } from "#lib/server/security";
import type { RedditConfig } from "#lib/common/types";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import type { StoredAccount, accountCall } from "#lib/server/accounts";

export interface MetaPage {
  id: string;
  name: string;
  accessToken: string;
  instagram?: {
    id: string;
    username: string;
  };
}

/** A Page's run, with its settings filled in. */
export interface FacebookPageRun {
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

/** One Reddit node's run as a connected account. */
export interface RedditRun {
  config: RedditConfig;
  filled: {
    title: string;
    text: string;
    url: string;
    thingId: string;
  };
  /** A picture post's picture. */
  file?: Attachment;
  account: StoredAccount;
  token: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

/** One entry of a Reddit listing: a comment (t1), or "more" standing for comments left out. */
export interface RedditThing {
  kind: string;
  data: Record<string, unknown>;
}

/** Calls TikTok with the account's token, and returns the reply's data. */
export type TikTokCall = (path: string, json: unknown, what: string) => Promise<Record<string, unknown>>;

export interface XProcessingInfo {
  state: "pending" | "in_progress" | "succeeded" | "failed";
  check_after_secs?: number;
  error?: { message?: string };
}

export interface XUploadedMedia {
  id: string;
  processing_info?: XProcessingInfo;
}

/** Calls X's media upload, and returns the file as it stands. */
export type XMediaCall = (path: string, init: Parameters<typeof accountCall>[0]["init"]) => Promise<XUploadedMedia>;
