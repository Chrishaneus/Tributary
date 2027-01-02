import { NODE_DEFAULTS } from "#lib/common/constants";
import type { InstagramConfig } from "#lib/common/types";
import { PROCESSING, runInstagram } from "#lib/server/nodes/social/instagram.ts";
import {
  connectAccount,
  fakeNetwork,
  open,
  reply,
  signal,
} from "#lib/testing/social.ts";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

const net = fakeNetwork();
const PAGES = [
  { id: "p1", name: "Acme", accessToken: "page-token-1", instagram: { id: "ig1", username: "acme" } },
  { id: "p2", name: "No IG", accessToken: "page-token-2" },
];

const run = (
  patch: Partial<InstagramConfig>,
  filled: Partial<{
    mediaUrl: string;
    caption: string;
    mediaId: string;
    commentId: string;
  }> = {},
) =>
  runInstagram({
    config: { ...NODE_DEFAULTS.instagram.config, page: "p1", ...patch },
    filled: { mediaUrl: "", caption: "", mediaId: "", commentId: "", ...filled },
    signal: signal(),
    policy: open,
  });

const saved = { ...PROCESSING };

beforeEach(() =>
  Object.assign(PROCESSING, {
    intervalMs: 1,
    tries: 3,
  }),
);
afterEach(() => Object.assign(PROCESSING, saved));

describe("Instagram node", () => {
  it("doesn't fail a post that went out when its address can't be read", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["POST https://graph.facebook.com/v27.0/ig1/media"] = () => reply({ id: "cont1" });
    net.routes["GET https://graph.facebook.com/v27.0/cont1"] = () => reply({ status_code: "FINISHED" });
    net.routes["POST https://graph.facebook.com/v27.0/ig1/media_publish"] = () => reply({ id: "m1" });
    net.routes["GET https://graph.facebook.com/v27.0/m1"] = () => reply({ error: { message: "Try again" } }, 500);

    const result = await run({ account }, { mediaUrl: "https://cdn.example.com/a.jpg" });

    expect(JSON.parse(result.text)).toEqual({
      id: "m1",
      url: null,
    });
  });

  it("publishes a photo: a container, then publishing it, then its address", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["POST https://graph.facebook.com/v27.0/ig1/media"] = () => reply({ id: "cont1" });
    net.routes["GET https://graph.facebook.com/v27.0/cont1"] = () => reply({ status_code: "FINISHED" });
    net.routes["POST https://graph.facebook.com/v27.0/ig1/media_publish"] = () => reply({ id: "m1" });
    net.routes["GET https://graph.facebook.com/v27.0/m1"] = () =>
      reply({ permalink: "https://www.instagram.com/p/abc/" });
    const result = await run(
      { account },
      {
        mediaUrl: "https://cdn.example.com/a.jpg",
        caption: "Hello #tributary",
      },
    );

    expect(JSON.parse(result.text)).toEqual({
      id: "m1",
      url: "https://www.instagram.com/p/abc/",
    });
    expect(net.calls[0].form).toEqual({
      image_url: "https://cdn.example.com/a.jpg",
      caption: "Hello #tributary",
    });
    expect(net.calls[2].form).toEqual({ creation_id: "cont1" });
    expect(net.calls.every((call) => call.headers.authorization === "Bearer page-token-1")).toBe(true);
  });

  it("waits while a reel is processed, then publishes it", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });
    const statuses = ["IN_PROGRESS", "IN_PROGRESS", "FINISHED"];

    net.routes["POST https://graph.facebook.com/v27.0/ig1/media"] = () => reply({ id: "cont2" });
    net.routes["GET https://graph.facebook.com/v27.0/cont2"] = () => reply({ status_code: statuses.shift() });
    net.routes["POST https://graph.facebook.com/v27.0/ig1/media_publish"] = () => reply({ id: "m2" });
    net.routes["GET https://graph.facebook.com/v27.0/m2"] = () =>
      reply({ permalink: "https://www.instagram.com/reel/x/" });
    await run(
      {
        account,
        action: "reel",
      },
      {
        mediaUrl: "https://cdn.example.com/v.mp4",
        caption: "c",
      },
    );
    expect(net.calls[0].form).toEqual({
      media_type: "REELS",
      video_url: "https://cdn.example.com/v.mp4",
      caption: "c",
    });
    expect(net.calls.filter((call) => call.url.includes("/cont2?"))).toHaveLength(3);
  });

  it("doesn't publish when processing fails or takes too long", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["POST https://graph.facebook.com/v27.0/ig1/media"] = () => reply({ id: "cont3" });
    net.routes["GET https://graph.facebook.com/v27.0/cont3"] = () => reply({ status_code: "ERROR" });
    await expect(run({ account }, { mediaUrl: "https://cdn.example.com/a.jpg" })).rejects.toThrow(
      "Instagram couldn't process the photo (ERROR)",
    );
    net.routes["GET https://graph.facebook.com/v27.0/cont3"] = () => reply({ status_code: "IN_PROGRESS" });
    await expect(run({ account }, { mediaUrl: "https://cdn.example.com/a.jpg" })).rejects.toThrow("still processing");
    expect(net.calls.some((call) => call.url.includes("media_publish"))).toBe(false);
  });

  it("reads a post's comments", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["GET https://graph.facebook.com/v27.0/m1/comments"] = () =>
      reply({
        data: [
          { id: "c1", text: "Love it", username: "bo", timestamp: "2026-12-24T10:00:00+0000" },
          {
            id: "c2",
            text: "How much?",
            username: "cy",
            timestamp: "2026-12-23T10:00:00+0000",
            replies: { data: [{ id: "r1" }] },
          },
        ],
      });
    const result = await run(
      {
        account,
        action: "comments",
      },
      { mediaId: "m1" },
    );

    expect(JSON.parse(result.text)).toEqual([
      { id: "c1", text: "Love it", username: "bo", createdAt: "2026-12-24T10:00:00+0000", replies: 0 },
      { id: "c2", text: "How much?", username: "cy", createdAt: "2026-12-23T10:00:00+0000", replies: 1 },
    ]);
  });

  it("explains a Page without Instagram, and a file that isn't at a public https address", async () => {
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
          page: "p2",
        },
        { mediaUrl: "https://a/b.jpg" },
      ),
    ).rejects.toThrow("The Page No IG has no linked Instagram");
    await expect(run({ account }, { mediaUrl: "file:///etc/passwd" })).rejects.toThrow("public https:// address");
    expect(net.calls).toEqual([]);
  });

  it("replies to a comment", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["POST https://graph.facebook.com/v27.0/c2/replies"] = () => reply({ id: "r2" });
    const result = await run(
      {
        account,
        action: "reply",
      },
      {
        commentId: "c2",
        caption: "It's free",
      },
    );

    expect(JSON.parse(result.text)).toEqual({
      id: "r2",
      replyTo: "c2",
    });
    expect(net.calls.map((call) => call.form)).toEqual([{ message: "It's free" }]);
    await expect(
      run(
        {
          account,
          action: "reply",
        },
        { caption: "x" },
      ),
    ).rejects.toThrow("Enter the id of the comment");
    await expect(
      run(
        {
          account,
          action: "reply",
        },
        { commentId: "c2" },
      ),
    ).rejects.toThrow("The reply is empty");
  });
});
