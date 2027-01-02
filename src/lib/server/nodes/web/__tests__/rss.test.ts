import { parseFeed, readFeed } from "#lib/server/nodes/web/rss.ts";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const RSS = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Example &amp; Co blog</title>
    <item>
      <title><![CDATA[First <post>]]></title>
      <link>https://example.com/1</link>
      <pubDate>Mon, 14 Dec 2026 09:00:00 GMT</pubDate>
      <description>&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</description>
    </item>
    <item>
      <title>Second post</title>
      <guid>https://example.com/2</guid>
      <content:encoded><![CDATA[<p>Full <em>text</em></p>]]></content:encoded>
    </item>
    <item><title>Third</title><link>https://example.com/3</link></item>
  </channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom feed</title>
  <entry>
    <title type="html">Release 2.0</title>
    <link rel="self" href="https://example.com/self"/>
    <link rel="alternate" href="https://example.com/releases/2"/>
    <updated>2026-12-15T10:00:00Z</updated>
    <summary>Big release</summary>
  </entry>
</feed>`;

describe("parseFeed", () => {
  it("reads RSS items, unwrapping CDATA and turning HTML summaries into text", () => {
    const feed = parseFeed(RSS, 20);

    expect(feed.title).toBe("Example & Co blog");
    expect(feed.items[0]).toEqual({
      title: "First <post>",
      link: "https://example.com/1",
      published: "Mon, 14 Dec 2026 09:00:00 GMT",
      summary: "Hello world",
    });

    // No <link>: the guid is used; content:encoded is preferred over description.
    expect(feed.items[1]).toMatchObject({
      link: "https://example.com/2",
      summary: "Full text",
    });
  });

  it("reads Atom entries, taking the alternate link", () => {
    expect(parseFeed(ATOM, 20)).toEqual({
      title: "Atom feed",
      items: [
        {
          title: "Release 2.0",
          link: "https://example.com/releases/2",
          published: "2026-12-15T10:00:00Z",
          summary: "Big release",
        },
      ],
    });
  });

  it("keeps only the newest items", () => {
    expect(parseFeed(RSS, 2).items.map((item) => item.title)).toEqual(["First <post>", "Second post"]);
  });

  it("says when a page isn't a feed", () => {
    expect(() => parseFeed("<html><body>Hi</body></html>", 5)).toThrow(/didn't return an RSS or Atom feed/);
  });
});

describe("readFeed", () => {
  afterEach(() => vi.restoreAllMocks());

  it("fetches the feed and outputs a JSON list", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(RSS));
    const result = await readFeed({
      url: "https://example.com/feed",
      limit: 1,
      signal: new AbortController().signal,
      policy: {
        blockPrivate: false,
        allowedHosts: [],
      },
    });

    expect(JSON.parse(result.text)).toHaveLength(1);
    expect(result.meta).toEqual({
      feedTitle: "Example & Co blog",
      items: 1,
    });
  });

  it("follows the network rules", async () => {
    await expect(
      readFeed({
        url: "http://169.254.169.254/feed",
        limit: 5,
        signal: new AbortController().signal,
        policy: {
          blockPrivate: false,
          allowedHosts: [],
        },
      }),
    ).rejects.toThrow(/link-local/);
  });
});
