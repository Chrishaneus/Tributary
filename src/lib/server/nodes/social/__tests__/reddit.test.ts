import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { RedditConfig } from "#lib/common/types.ts";
import { runReddit } from "#lib/server/nodes/social/reddit.ts";
import { connectAccount, fakeNetwork, open, reply, signal } from "#lib/testing/social.ts";

const net = fakeNetwork();
const run = (
  patch: Partial<RedditConfig>,
  filled: Partial<{
    title: string;
    text: string;
    url: string;
    thingId: string;
  }> = {},
) =>
  runReddit({
    config: { ...NODE_DEFAULTS.reddit.config, ...patch },
    filled: { title: "", text: "", url: "", thingId: "", ...filled },
    signal: signal(),
    policy: open,
  });

describe("Reddit node", () => {
  it("submits a text post, naming the app and account in its User-Agent", async () => {
    const account = await connectAccount({
      provider: "reddit",
      id: "abc",
      name: "u/tributary",
    });

    net.routes["POST https://oauth.reddit.com/api/submit"] = () =>
      reply({ json: { errors: [], data: { name: "t3_xyz", url: "https://www.reddit.com/r/test/comments/xyz/hi/" } } });
    const result = await run(
      {
        account,
        subreddit: "r/test",
      },
      {
        title: "Hi",
        text: "**Body**",
      },
    );

    expect(JSON.parse(result.text)).toEqual({
      id: "t3_xyz",
      url: "https://www.reddit.com/r/test/comments/xyz/hi/",
    });
    expect(net.calls[0].form).toEqual({
      sr: "test",
      kind: "self",
      title: "Hi",
      text: "**Body**",
      api_type: "json",
    });
    expect(net.calls[0].headers["user-agent"]).toBe("web:tributary:1.0 (by /u/tributary)");
  });

  it("submits a link post", async () => {
    const account = await connectAccount({
      provider: "reddit",
      id: "abc",
      name: "u/tributary",
    });

    net.routes["POST https://oauth.reddit.com/api/submit"] = () =>
      reply({ json: { errors: [], data: { name: "t3_l" } } });
    await run(
      {
        account,
        subreddit: "test",
        kind: "link",
      },
      {
        title: "Look",
        url: "https://example.com/a",
      },
    );
    expect(net.calls[0].form).toMatchObject({
      kind: "link",
      url: "https://example.com/a",
    });
    expect(net.calls[0].form).not.toHaveProperty("text");
  });

  it("reports the errors Reddit sends with a 200", async () => {
    const account = await connectAccount({
      provider: "reddit",
      id: "abc",
      name: "u/tributary",
    });

    net.routes["POST https://oauth.reddit.com/api/submit"] = () =>
      reply({ json: { errors: [["SUBREDDIT_NOEXIST", "that subreddit doesn't exist", "sr"]] } });
    await expect(
      run(
        {
          account,
          subreddit: "nope",
        },
        { title: "Hi" },
      ),
    ).rejects.toThrow("Posting failed: that subreddit doesn't exist.");
  });

  it("comments on a post", async () => {
    const account = await connectAccount({
      provider: "reddit",
      id: "abc",
      name: "u/tributary",
    });

    net.routes["POST https://oauth.reddit.com/api/comment"] = () =>
      reply({
        json: { errors: [], data: { things: [{ data: { name: "t1_c", permalink: "/r/test/comments/xyz/hi/c/" } }] } },
      });
    const result = await run(
      {
        account,
        action: "comment",
      },
      {
        thingId: "t3_xyz",
        text: "Nice",
      },
    );

    expect(JSON.parse(result.text)).toEqual({
      id: "t1_c",
      permalink: "https://www.reddit.com/r/test/comments/xyz/hi/c/",
    });
    expect(net.calls[0].form).toEqual({
      thing_id: "t3_xyz",
      text: "Nice",
      api_type: "json",
    });
    await expect(
      run(
        {
          account,
          action: "comment",
        },
        {
          thingId: "xyz",
          text: "Nice",
        },
      ),
    ).rejects.toThrow("full name");
  });

  it("reads a subreddit's newest posts", async () => {
    const account = await connectAccount({
      provider: "reddit",
      id: "abc",
      name: "u/tributary",
    });

    net.routes["GET https://oauth.reddit.com/r/test/new"] = () =>
      reply({
        data: {
          children: [
            {
              data: {
                name: "t3_1",
                title: "First",
                author: "ada",
                selftext: "Hello",
                url: "https://www.reddit.com/r/test/comments/1/first/",
                permalink: "/r/test/comments/1/first/",
                created_utc: 1_798_000_000,
              },
            },
          ],
        },
      });
    const result = await run({
      account,
      action: "new",
      subreddit: "test",
      limit: 5,
    });

    expect(JSON.parse(result.text)).toEqual([
      {
        id: "t3_1",
        title: "First",
        author: "ada",
        text: "Hello",
        url: "https://www.reddit.com/r/test/comments/1/first/",
        permalink: "https://www.reddit.com/r/test/comments/1/first/",
        createdAt: new Date(1_798_000_000_000).toISOString(),
      },
    ]);

    expect(new URL(net.calls[0].url).searchParams.get("limit")).toBe("5");
  });
});
