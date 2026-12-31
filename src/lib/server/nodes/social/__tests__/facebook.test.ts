import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { FacebookConfig } from "#lib/common/types.ts";
import { updateAccount } from "#lib/server/accounts/store.ts";
import { runFacebook } from "#lib/server/nodes/social/facebook.ts";
import { connectAccount, fakeNetwork, open, reply, signal } from "#lib/testing/social.ts";

const net = fakeNetwork();
const PAGES = [{ id: "p1", name: "Acme", accessToken: "page-token-1" }];
const run = (
  patch: Partial<FacebookConfig>,
  filled: Partial<{
    message: string;
    link: string;
    postId: string;
  }> = {},
) =>
  runFacebook({
    config: { ...NODE_DEFAULTS.facebook.config, page: "p1", ...patch },
    filled: { message: "", link: "", postId: "", ...filled },
    signal: signal(),
    policy: open,
  });

describe("Facebook node", () => {
  it("posts to the Page with the Page's own token", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["POST https://graph.facebook.com/v27.0/p1/feed"] = () => reply({ id: "p1_99" });
    const result = await run(
      { account },
      {
        message: "New post",
        link: "https://example.com/news",
      },
    );

    expect(JSON.parse(result.text)).toEqual({
      id: "p1_99",
      url: "https://www.facebook.com/p1_99",
    });
    expect(net.calls[0].headers.authorization).toBe("Bearer page-token-1");
    expect(net.calls[0].form).toEqual({
      message: "New post",
      link: "https://example.com/news",
    });
  });

  it("reads a post's top-level comments", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["GET https://graph.facebook.com/v27.0/p1_99/comments"] = () =>
      reply({ data: [{ id: "c1", message: "Nice", from: { name: "Bo" }, created_time: "2026-12-24T10:00:00+0000" }] });
    const result = await run(
      {
        account,
        action: "comments",
        limit: 10,
      },
      { postId: "p1_99" },
    );

    expect(JSON.parse(result.text)).toEqual([
      { id: "c1", message: "Nice", from: "Bo", createdAt: "2026-12-24T10:00:00+0000" },
    ]);

    const params = new URL(net.calls[0].url).searchParams;

    expect(params.get("filter")).toBe("toplevel");
    expect(params.get("limit")).toBe("10");
  });

  it("explains a Page the account no longer manages, an empty post, and a bad link", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    await expect(
      run(
        {
          account,
          page: "p9",
        },
        { message: "x" },
      ),
    ).rejects.toThrow("doesn't manage that Page any more");
    await expect(run({ account }, { message: " " })).rejects.toThrow("The post is empty");
    await expect(run({ account }, { link: "javascript:alert(1)" })).rejects.toThrow("must be an http:// or https://");
    await expect(run({ account: "x:1" }, { message: "x" })).rejects.toThrow("Choose a Facebook account");
  });

  it("keeps working after the person's own sign-in expires, since Page tokens don't", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    await updateAccount(
      account,
      (account) => account && { ...account, tokens: { accessToken: "expired", expiresAt: Date.now() - 1000 } },
    );
    net.routes["POST https://graph.facebook.com/v27.0/p1/feed"] = () => reply({ id: "p1_100" });
    await expect(run({ account }, { message: "Still works" })).resolves.toBeDefined();
    expect(net.calls[0].headers.authorization).toBe("Bearer page-token-1");
  });
});
