import type { FeedItem } from "#lib/server/nodes/types.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { MAX_FEED_ITEMS } from "#lib/common/constants/limits.ts";
import { decodeEntities, htmlToText } from "#lib/server/nodes/html-text.ts";
import { guardedFetch } from "#lib/server/security/network-guard.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";

const FETCH_TIMEOUT_MS = 30_000;
const MAX_FEED_CHARACTERS = 5_000_000;
const MAX_SUMMARY_CHARACTERS = 1000;

/** The inner text of the first <name> element in `xml`, or "". Handles attributes and namespaced names. */
function element(
  xml: string,
  name: string,
): string {
  const escaped = name.replace(":", "\\:");
  return xml.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, "i"))?.[1] ?? "";
}

/** Unwraps CDATA, or decodes entities in plain text. */
function textOf(raw: string): string {
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return (cdata ? cdata[1] : decodeEntities(raw)).trim();
}

/** Atom links: prefer rel="alternate" (the page), else the first link. */
function atomLink(entry: string): string {
  const links = [...entry.matchAll(/<link\b([^>]*?)\/?>/gi)].map(([, attributes]) => attributes);
  const pick =
    links.find((link) => /rel=["']alternate["']/i.test(link)) ?? links.find((link) => !/rel=/i.test(link)) ?? links[0];

  return decodeEntities(pick?.match(/href=["']([^"']+)["']/i)?.[1] ?? "");
}

/** Parses an RSS 2.0 or Atom feed into items, newest first as the feed lists them. */
export function parseFeed(
  xml: string,
  limit: number,
): {
  title: string;
  items: FeedItem[];
} {
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const pattern = isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi;
  const blocks = [...xml.matchAll(pattern)].map(([block]) => block);
  if (blocks.length === 0 && !/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) {
    throw new Error("That address didn't return an RSS or Atom feed.");
  }

  // The feed's own title comes before the first item.
  const head = blocks.length ? xml.slice(0, xml.indexOf(blocks[0])) : xml;

  const items = blocks.slice(0, limit).map((block) => {
    const body =
      element(block, "content:encoded") ||
      element(block, "description") ||
      element(block, "summary") ||
      element(block, "content");
    const summary = htmlToText(textOf(body));

    return {
      // Titles are plain text; CDATA lets them contain "<" without it being markup.
      title: textOf(element(block, "title")),
      link: isAtom ? atomLink(block) : textOf(element(block, "link")) || textOf(element(block, "guid")),
      published: textOf(
        element(block, "pubDate") ||
          element(block, "published") ||
          element(block, "updated") ||
          element(block, "dc:date"),
      ),
      summary: summary.length > MAX_SUMMARY_CHARACTERS ? `${summary.slice(0, MAX_SUMMARY_CHARACTERS)}…` : summary,
    };
  });

  return { title: textOf(element(head, "title")), items };
}

/** Fetches a feed (following the network rules) and returns its newest `limit` items. */
export async function readFeed({
  url,
  limit,
  signal,
  policy,
}: {
  url: string;
  limit: number;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  if (!/^https?:\/\//i.test(url.trim())) {
    throw new Error(`The feed URL must start with http:// or https:// (got "${url}").`);
  }

  const response = await guardedFetch(
    url.trim(),
    {
      method: "GET",
      headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
    },
    policy,
  );
  if (!response.ok) {
    throw new Error(`The feed answered ${response.status} ${response.statusText}.`);
  }

  const xml = (await response.text()).slice(0, MAX_FEED_CHARACTERS);
  const feed = parseFeed(xml, Math.min(Math.max(1, limit), MAX_FEED_ITEMS));

  return { text: JSON.stringify(feed.items, null, 2), meta: { feedTitle: feed.title, items: feed.items.length } };
}
