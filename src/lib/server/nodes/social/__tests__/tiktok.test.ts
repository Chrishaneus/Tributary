import { NODE_DEFAULTS } from "#lib/common/constants";
import type { TikTokConfig } from "#lib/common/types";
import { PUBLISHING, runTikTok } from "#lib/server/nodes/social/tiktok.ts";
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
const API = "https://open.tiktokapis.com/v2/post/publish";
const ok = (data: unknown) =>
  reply({
    data,
    error: { code: "ok", message: "" },
  });
const run = (
  patch: Partial<TikTokConfig>,
  videoUrl = "https://cdn.example.com/v.mp4",
  title = "Hi",
) =>
  runTikTok({
    config: { ...NODE_DEFAULTS.tiktok.config, ...patch },
    filled: { videoUrl, title },
    signal: signal(),
    policy: open,
  });

const saved = { ...PUBLISHING };

beforeEach(() =>
  Object.assign(PUBLISHING, {
    intervalMs: 1,
    tries: 3,
  }),
);
afterEach(() => Object.assign(PUBLISHING, saved));

describe("TikTok node", () => {
  it("checks the allowed privacy, starts the post from the URL, and waits until it's published", async () => {
    const account = await connectAccount({
      provider: "tiktok",
      id: "oid",
      name: "Ada TT",
    });
    const statuses = ["PROCESSING_DOWNLOAD", "PUBLISH_COMPLETE"];

    net.routes[`POST ${API}/creator_info/query/`] = () =>
      ok({ privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"] });
    net.routes[`POST ${API}/video/init/`] = () => ok({ publish_id: "v_pub_1" });
    net.routes[`POST ${API}/status/fetch/`] = () =>
      ok({
        status: statuses.shift(),
        publicaly_available_post_id: [7_123_456_789],
      });
    const result = await run(
      {
        account,
        disableComment: true,
      },
      "https://cdn.example.com/v.mp4",
      "First video",
    );

    expect(JSON.parse(result.text)).toEqual({
      publishId: "v_pub_1",
      status: "PUBLISH_COMPLETE",
      postIds: ["7123456789"],
    });
    expect(net.calls[1].json).toEqual({
      post_info: {
        title: "First video",
        privacy_level: "SELF_ONLY",
        disable_comment: true,
        disable_duet: false,
        disable_stitch: false,
        brand_content_toggle: false,
        brand_organic_toggle: false,
      },
      source_info: { source: "PULL_FROM_URL", video_url: "https://cdn.example.com/v.mp4" },
    });

    expect(net.calls[2].json).toEqual({ publish_id: "v_pub_1" });
  });

  it("refuses a privacy level the account can't use, listing the ones it can", async () => {
    const account = await connectAccount({
      provider: "tiktok",
      id: "oid",
      name: "Ada TT",
    });

    net.routes[`POST ${API}/creator_info/query/`] = () => ok({ privacy_level_options: ["SELF_ONLY"] });
    await expect(
      run({
        account,
        privacy: "PUBLIC_TO_EVERYONE",
      }),
    ).rejects.toThrow('Ada TT can\'t post for "everyone" right now; TikTok allows: only me.');
    expect(net.calls).toHaveLength(1);
  });

  it("explains an app TikTok hasn't reviewed, and an unverified video domain", async () => {
    const account = await connectAccount({
      provider: "tiktok",
      id: "oid",
      name: "Ada TT",
    });

    net.routes[`POST ${API}/creator_info/query/`] = () => ok({ privacy_level_options: [] });
    net.routes[`POST ${API}/video/init/`] = () =>
      reply({ error: { code: "unaudited_client_can_only_post_to_private_accounts", message: "x" } }, 403);
    await expect(
      run({
        account,
        privacy: "FOLLOWER_OF_CREATOR",
      }),
    ).rejects.toThrow('until TikTok has reviewed the app, it can only post privately. Choose "Only me"');
    net.routes[`POST ${API}/video/init/`] = () =>
      reply({ error: { code: "url_ownership_unverified", message: "x" } }, 403);
    await expect(run({ account })).rejects.toThrow("only fetches videos from domains verified for the app");
  });

  it("reports a failed post, and gives up waiting after a while without failing", async () => {
    const account = await connectAccount({
      provider: "tiktok",
      id: "oid",
      name: "Ada TT",
    });

    net.routes[`POST ${API}/creator_info/query/`] = () => ok({ privacy_level_options: ["SELF_ONLY"] });
    net.routes[`POST ${API}/video/init/`] = () => ok({ publish_id: "p" });
    net.routes[`POST ${API}/status/fetch/`] = () =>
      ok({
        status: "FAILED",
        fail_reason: "file_format_check_failed",
      });
    await expect(run({ account })).rejects.toThrow("TikTok couldn't publish the video: file_format_check_failed.");
    net.routes[`POST ${API}/status/fetch/`] = () => ok({ status: "PROCESSING_UPLOAD" });
    const result = await run({ account });

    expect(JSON.parse(result.text)).toMatchObject({
      publishId: "p",
      status: "PROCESSING_UPLOAD",
    });
  });

  it("doesn't fail a post that was sent when checking on it fails", async () => {
    const account = await connectAccount({
      provider: "tiktok",
      id: "oid",
      name: "Ada TT",
    });
    let checks = 0;

    net.routes[`POST ${API}/creator_info/query/`] = () => ok({ privacy_level_options: ["SELF_ONLY"] });
    net.routes[`POST ${API}/video/init/`] = () => ok({ publish_id: "p" });
    net.routes[`POST ${API}/status/fetch/`] = () =>
      ++checks === 1 ? new Response("Bad gateway", { status: 502 }) : ok({ status: "PUBLISH_COMPLETE" });
    expect(JSON.parse((await run({ account })).text)).toMatchObject({ status: "PUBLISH_COMPLETE" });

    net.routes[`POST ${API}/status/fetch/`] = () => new Response("Bad gateway", { status: 502 });
    expect(JSON.parse((await run({ account })).text)).toMatchObject({
      publishId: "p",
      status: "UNKNOWN",
    });
  });

  it("needs the video at a public https address", async () => {
    const account = await connectAccount({
      provider: "tiktok",
      id: "oid",
      name: "Ada TT",
    });
    await expect(run({ account }, "http://cdn.example.com/v.mp4")).rejects.toThrow("public https:// address");
  });
});
