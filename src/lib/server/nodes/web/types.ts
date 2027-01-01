import type { BrowserConfig } from "#lib/common/types";

export interface BrowserRequest {
  url: string;
  action: BrowserConfig["action"];
  selector: string;
  waitFor: string;
}

export interface FeedItem {
  title: string;
  link: string;
  published: string;
  summary: string;
}
