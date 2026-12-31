import type { BrowserConfig } from "#lib/common/types.ts";

export interface BrowserRequest {
  url: string;
  action: BrowserConfig["action"];
  selector: string;
  waitFor: string;
}

/** Chat services that take messages through a webhook URL. */
export type ChatService = "slack" | "discord" | "teams";

export interface EmailRequest {
  to: string;
  subject: string;
  body: string;
  html: boolean;
  /** Sender address; empty uses the login name from the SMTP URL. */
  from: string;
  /** Secret holding the SMTP URL, such as smtps://user:password@smtp.example.com:465. */
  smtpSecret: string;
}

export interface FeedItem {
  title: string;
  link: string;
  published: string;
  summary: string;
}
