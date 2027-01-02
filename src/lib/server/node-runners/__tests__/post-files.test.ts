// Files posted by the social media nodes: from the node's settings to the requests each network gets.
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { NodeConfigMap } from "#lib/common/types";
import { socialRunners } from "#lib/server/node-runners/social.ts";
import type { NodeRun } from "#lib/server/node-runners/types.ts";
import {
  connectAccount,
  fakeNetwork,
  reply,
  signal,
} from "#lib/testing/social.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

const net = fakeNetwork();
const MEGABYTE = 1024 * 1024;

beforeAll(async () => {
  const folder = path.join(testFolder, "files");

  await mkdir(folder, { recursive: true });
  for (const name of ["cat.jpg", "clip.mp4", "report.pdf"]) {
    await writeFile(path.join(folder, name), name);
  }

  await writeFile(path.join(folder, "long.mp4"), Buffer.alloc(9 * MEGABYTE));
});

const run = <K extends keyof typeof socialRunners>(
  kind: K,
  config: Partial<NodeConfigMap[K]>,
) =>
  socialRunners[kind](
    { ...NODE_DEFAULTS[kind].config, ...config } as NodeConfigMap[K],
    {
      input: "",
      signal: signal(),
      fill: (text: string) => text,
    } as NodeRun,
  );

/** The calls made, as "METHOD path". */
const paths = () => net.calls.map(({ method, url }) => `${method} ${new URL(url).pathname}${new URL(url).search}`);

const uploaded = async (file: File | undefined) => file && [file.name, file.type, await file.text()];

describe("X", () => {
  const connect = () =>
    connectAccount({
      provider: "x",
      id: "1",
      name: "@ada",
    });

  it("uploads an image, then posts with it", async () => {
    const account = await connect();

    net.routes["https://api.x.com/2/media/upload"] = () => reply({ data: { id: "m1" } });
    net.routes["https://api.x.com/2/tweets"] = () => reply({ data: { id: "9" } });
    await run("x", {
      account,
      text: "Look",
      file: "cat.jpg",
    });

    expect(net.calls[0].form).toEqual({ media_category: "tweet_image" });
    expect(net.calls[0].headers.authorization).toBe("Bearer account-token-1");
    expect(await uploaded(net.calls[0].files?.media)).toEqual(["cat.jpg", "image/jpeg", "cat.jpg"]);
    expect(net.calls[1].json).toEqual({
      text: "Look",
      media: { media_ids: ["m1"] },
    });
  });

  it("uploads a video in parts, and waits until X has processed it", async () => {
    const account = await connect();
    const processing = (state: string) =>
      reply({ data: { id: "m2", processing_info: { state, check_after_secs: 0 } } });

    net.routes["POST https://api.x.com/2/media/upload/initialize"] = () => reply({ data: { id: "m2" } });
    net.routes["POST https://api.x.com/2/media/upload/m2/append"] = () => new Response(null, { status: 204 });
    net.routes["POST https://api.x.com/2/media/upload/m2/finalize"] = () => processing("pending");
    net.routes["GET https://api.x.com/2/media/upload?command=STATUS"] = () => processing("succeeded");
    net.routes["https://api.x.com/2/tweets"] = () => reply({ data: { id: "9" } });
    await run("x", {
      account,
      text: "",
      file: "long.mp4",
    });

    expect(paths()).toEqual([
      "POST /2/media/upload/initialize",
      "POST /2/media/upload/m2/append",
      "POST /2/media/upload/m2/append",
      "POST /2/media/upload/m2/append",
      "POST /2/media/upload/m2/finalize",
      "GET /2/media/upload?command=STATUS&media_id=m2",
      "POST /2/tweets",
    ]);
    expect(net.calls[0].json).toEqual({
      media_type: "video/mp4",
      total_bytes: 9 * MEGABYTE,
      media_category: "tweet_video",
    });
    expect(net.calls.slice(1, 4).map(({ form, files }) => [form?.segment_index, files?.media.size])).toEqual([
      ["0", 4 * MEGABYTE],
      ["1", 4 * MEGABYTE],
      ["2", MEGABYTE],
    ]);
    expect(net.calls[6].json).toEqual({ media: { media_ids: ["m2"] } });
  });

  it("explains a refusal, and posts nothing", async () => {
    const account = await connect();

    net.routes["https://api.x.com/2/media/upload"] = () => reply({ detail: "Not permitted" }, 403);
    await expect(
      run("x", {
        account,
        text: "Look",
        file: "cat.jpg",
      }),
    ).rejects.toThrow(/403.*needs reconnecting/);
    await expect(
      run("x", {
        account,
        text: "Look",
        file: "report.pdf",
      }),
    ).rejects.toThrow("is neither");
    expect(net.calls).toHaveLength(1);
  });
});

it("LinkedIn: uploads an image as the post's author, then posts with it", async () => {
  const account = await connectAccount({
    provider: "linkedin",
    id: "1",
    name: "Ada",
    extra: { personUrn: "urn:li:person:1" },
  });

  net.routes["POST https://api.linkedin.com/rest/images?action=initializeUpload"] = () =>
    reply({ value: { uploadUrl: "https://www.linkedin.com/upload/1", image: "urn:li:image:7" } });
  net.routes["PUT https://www.linkedin.com/upload/1"] = () => new Response(null, { status: 201 });
  net.routes["POST https://api.linkedin.com/rest/posts"] = () =>
    new Response(null, {
      status: 201,
      headers: { "x-restli-id": "urn:li:share:9" },
    });
  await run("linkedin", {
    account,
    text: "Look",
    file: "cat.jpg",
  });

  expect(net.calls[0].json).toEqual({ initializeUploadRequest: { owner: "urn:li:person:1" } });
  expect(Buffer.from(net.calls[1].bytes!).toString()).toBe("cat.jpg");
  expect(net.calls[2].json).toMatchObject({
    commentary: "Look",
    content: { media: { id: "urn:li:image:7" } },
  });
  await expect(
    run("linkedin", {
      account,
      text: "Look",
      file: "clip.mp4",
    }),
  ).rejects.toThrow("JPEG, PNG and GIF");
});

describe("Meta", () => {
  const connect = () =>
    connectAccount({
      provider: "meta",
      id: "1",
      name: "Ada",
      extra: {
        pages: [{ id: "77", name: "Shop", accessToken: "page-token", instagram: { id: "88", username: "shop" } }],
      },
    });

  it("posts a photo or a video to a Page", async () => {
    const account = await connect();
    const config = { account, page: "77", message: "Look" };

    net.routes["https://graph.facebook.com/"] = () =>
      reply({
        id: "photo-1",
        post_id: "77_5",
      });
    net.routes["https://graph-video.facebook.com/"] = () => reply({ id: "video-1" });

    const posted = await run("facebook", {
      ...config,
      file: "cat.jpg",
    });

    expect(JSON.parse(posted.output)).toMatchObject({ id: "77_5" });
    expect(net.calls[0].url).toMatch(/\/77\/photos$/);
    expect(net.calls[0].form).toEqual({ caption: "Look" });
    expect(await uploaded(net.calls[0].files?.source)).toEqual(["cat.jpg", "image/jpeg", "cat.jpg"]);

    await run("facebook", {
      ...config,
      file: "clip.mp4",
    });
    expect(net.calls[1].url).toMatch(/\/77\/videos$/);
    expect(net.calls[1].form).toEqual({ description: "Look" });

    await expect(
      run("facebook", {
        ...config,
        file: "report.pdf",
      }),
    ).rejects.toThrow("is neither");
    await expect(
      run("facebook", {
        ...config,
        file: "cat.jpg",
        link: "https://a.test",
      }),
    ).rejects.toThrow("not both");
  });

  it("uploads a reel's video from the files folder", async () => {
    const account = await connect();
    const rupload = "https://rupload.facebook.com/ig-api-upload/v27.0/c1";

    net.routes["https://graph.facebook.com/"] = (call) => {
      if (call.url.endsWith("/88/media")) {
        return reply({
          id: "c1",
          uri: rupload,
        });
      }

      return reply(call.url.endsWith("media_publish") ? { id: "post-1" } : { status_code: "FINISHED" });
    };
    net.routes[rupload] = () => reply({ success: true });
    await run("instagram", {
      account,
      page: "77",
      action: "reel",
      mediaUrl: "clip.mp4",
      caption: "Hi",
    });

    expect(net.calls[0].form).toEqual({
      media_type: "REELS",
      upload_type: "resumable",
      caption: "Hi",
    });
    expect(net.calls[1].headers).toMatchObject({
      authorization: "OAuth page-token",
      offset: "0",
      file_size: "8",
    });
    expect(Buffer.from(net.calls[1].bytes!).toString()).toBe("clip.mp4");
    // A photo has to have an address.
    await expect(
      run("instagram", {
        account,
        page: "77",
        mediaUrl: "cat.jpg",
      }),
    ).rejects.toThrow("public https://");
  });
});

it("TikTok: uploads a video from the files folder, without the account's token", async () => {
  const account = await connectAccount({
    provider: "tiktok",
    id: "1",
    name: "ada",
  });
  const api = "https://open.tiktokapis.com/v2/post/publish";

  net.routes[`${api}/creator_info/query/`] = () =>
    reply({
      data: {},
      error: { code: "ok" },
    });
  net.routes[`${api}/video/init/`] = () =>
    reply({
      data: { publish_id: "p1", upload_url: "https://upload.tiktok.test/v/1" },
      error: { code: "ok" },
    });
  net.routes["PUT https://upload.tiktok.test/"] = () => new Response(null, { status: 201 });
  net.routes[`${api}/status/fetch/`] = () =>
    reply({
      data: { status: "PUBLISH_COMPLETE" },
      error: { code: "ok" },
    });
  await run("tiktok", {
    account,
    videoUrl: "clip.mp4",
    title: "Hi",
  });

  expect(net.calls[1].json).toMatchObject({
    source_info: { source: "FILE_UPLOAD", video_size: 8, chunk_size: 8, total_chunk_count: 1 },
  });
  expect(net.calls[2].headers).toEqual({
    "content-type": "video/mp4",
    "content-range": "bytes 0-7/8",
  });
  expect(Buffer.from(net.calls[2].bytes!).toString()).toBe("clip.mp4");
  await expect(
    run("tiktok", {
      account,
      videoUrl: "cat.jpg",
    }),
  ).rejects.toThrow("MP4, MOV and WebM");
});

it("Reddit: uploads a picture to Reddit's storage, without the account's token, then posts it", async () => {
  const account = await connectAccount({
    provider: "reddit",
    id: "1",
    name: "u/ada",
  });

  net.routes["https://oauth.reddit.com/api/media/asset.json"] = () =>
    reply({
      args: {
        action: "//storage.test/bucket",
        fields: [
          { name: "key", value: "t2/cat.jpg" },
          { name: "policy", value: "signed" },
        ],
      },
    });
  net.routes["https://storage.test/"] = () => new Response("<PostResponse/>", { status: 201 });
  net.routes["https://oauth.reddit.com/api/submit"] = () =>
    reply({ json: { errors: [], data: { user_submitted_page: "https://www.reddit.com/user/ada/submitted/" } } });
  const config = { account, subreddit: "cats", kind: "image", title: "Cat", file: "cat.jpg" } as const;
  const posted = await run("reddit", config);

  expect(net.calls[0].form).toEqual({
    filepath: "cat.jpg",
    mimetype: "image/jpeg",
  });
  expect(net.calls[1].headers).toEqual({});
  expect(net.calls[1].form).toEqual({
    key: "t2/cat.jpg",
    policy: "signed",
  });
  expect(await uploaded(net.calls[1].files?.file)).toEqual(["cat.jpg", "image/jpeg", "cat.jpg"]);
  expect(net.calls[2].form).toMatchObject({
    kind: "image",
    url: "https://storage.test/bucket/t2/cat.jpg",
  });
  expect(JSON.parse(posted.output)).toEqual({
    id: null,
    url: "https://www.reddit.com/user/ada/submitted/",
  });
  await expect(
    run("reddit", {
      ...config,
      file: "",
    }),
  ).rejects.toThrow("Give the picture to post.");
});
