import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { XConfig } from "#lib/common/types.ts";
import { runX } from "#lib/server/nodes/social/x.ts";
import { connectAccount, fakeNetwork, open, reply, signal } from "#lib/testing/social.ts";

const net = fakeNetwork();
const run = (
  patch: Partial<XConfig>,
  text = "",
  replyTo = "",
) =>
  runX({
    config: { ...NODE_DEFAULTS.x.config, ...patch },
    filled: { text, replyTo },
    signal: signal(),
    policy: open,
  });

describe("X node", () => {
  it("posts as the account", async () => {
    const account = await connectAccount({
      provider: "x",
      id: "42",
      name: "@tributary",
    });

    net.routes["POST https://api.x.com/2/tweets"] = () => reply({ data: { id: "1001", text: "Hello" } }, 201);
    const result = await run({ account }, "Hello from a workflow");

    expect(JSON.parse(result.text)).toEqual({
      id: "1001",
      url: "https://x.com/i/status/1001",
    });
    expect(net.calls[0].json).toEqual({ text: "Hello from a workflow" });
    expect(net.calls[0].headers.authorization).toBe("Bearer account-token-1");
  });

  it("replies to a post given by its address", async () => {
    const account = await connectAccount({
      provider: "x",
      id: "42",
      name: "@tributary",
    });

    net.routes["POST https://api.x.com/2/tweets"] = () => reply({ data: { id: "1002" } }, 201);
    await run(
      {
        account,
        action: "reply",
      },
      "Thanks!",
      "https://x.com/someone/status/998877?s=20",
    );
    expect(net.calls[0].json).toEqual({
      text: "Thanks!",
      reply: { in_reply_to_tweet_id: "998877" },
    });
    await expect(
      run(
        {
          account,
          action: "reply",
        },
        "Thanks!",
        "not a post",
      ),
    ).rejects.toThrow("Give the post to reply to");
  });

  it("reads mentions with their authors' handles", async () => {
    const account = await connectAccount({
      provider: "x",
      id: "42",
      name: "@tributary",
    });

    net.routes["GET https://api.x.com/2/users/42/mentions"] = () =>
      reply({
        data: [{ id: "5", text: "@tributary hi", author_id: "7", created_at: "2026-12-24T10:00:00.000Z" }],
        includes: { users: [{ id: "7", username: "ada" }] },
      });
    const result = await run({
      account,
      action: "mentions",
      maxResults: 10,
    });

    expect(JSON.parse(result.text)).toEqual([
      {
        id: "5",
        text: "@tributary hi",
        author: "@ada",
        createdAt: "2026-12-24T10:00:00.000Z",
        url: "https://x.com/i/status/5",
      },
    ]);

    expect(new URL(net.calls[0].url).searchParams.get("max_results")).toBe("10");
  });

  it("refuses an empty post, a missing account, and another network's account", async () => {
    const account = await connectAccount({
      provider: "x",
      id: "42",
      name: "@tributary",
    });

    await expect(run({ account }, "  ")).rejects.toThrow("The post is empty.");
    await expect(run({ account: "" }, "x")).rejects.toThrow("Choose an X account");
    await expect(run({ account: "reddit:1" }, "x")).rejects.toThrow("isn't an X account");
    await expect(run({ account: "x:999" }, "x")).rejects.toThrow("isn't connected any more");
  });

  it("explains X's refusal without showing the token", async () => {
    const account = await connectAccount({
      provider: "x",
      id: "42",
      name: "@tributary",
      token: "very-secret-token",
    });

    net.routes["POST https://api.x.com/2/tweets"] = (call) =>
      reply(
        {
          title: "Forbidden",
          detail: `Token ${call.headers.authorization} may not post duplicates`,
        },
        403,
      );
    const error = await run({ account }, "dup").catch((error: Error) => error.message);

    expect(error).toBe("Posting failed (403): Token Bearer [the token] may not post duplicates.");
  });
});
