import {
  describe,
  expect,
  it,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { LinkedInConfig } from "#lib/common/types";
import {
  commentTarget,
  escapeLittleText,
  runLinkedIn,
} from "#lib/server/nodes/social/linkedin.ts";
import {
  connectAccount,
  fakeNetwork,
  open,
  reply,
  signal,
} from "#lib/testing/social.ts";

const net = fakeNetwork();
const run = (
  patch: Partial<LinkedInConfig>,
  text: string,
  replyTo = "",
) =>
  runLinkedIn({
    config: { ...NODE_DEFAULTS.linkedin.config, ...patch },
    filled: { text, replyTo },
    signal: signal(),
    policy: open,
  });

describe("LinkedIn node", () => {
  it("posts as the member, with the API version headers, and reads the new post's id from a header", async () => {
    const account = await connectAccount({
      provider: "linkedin",
      id: "abc",
      name: "Ada L",
      extra: { personUrn: "urn:li:person:abc" },
    });

    net.routes["POST https://api.linkedin.com/rest/posts"] = () =>
      reply({}, 201, { "x-restli-id": "urn:li:share:123" });
    const result = await run({ account }, "Shipped it (finally) #launch");

    expect(JSON.parse(result.text)).toEqual({
      id: "urn:li:share:123",
      url: "https://www.linkedin.com/feed/update/urn:li:share:123/",
    });

    const [call] = net.calls;

    expect(call.headers).toMatchObject({
      "Linkedin-Version": "202607",
      "X-Restli-Protocol-Version": "2.0.0",
    });
    expect(call.json).toEqual({
      author: "urn:li:person:abc",
      commentary: "Shipped it \\(finally\\) \\#launch",
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    });
  });

  it("posts as a company page", async () => {
    const account = await connectAccount({
      provider: "linkedin",
      id: "abc",
      name: "Ada L",
      extra: { personUrn: "urn:li:person:abc" },
    });

    net.routes["POST https://api.linkedin.com/rest/posts"] = () => reply({}, 201, { "x-restli-id": "urn:li:share:9" });
    await run(
      {
        account,
        author: "organization",
        organizationId: "urn:li:organization:777",
      },
      "News",
    );
    expect(net.calls[0].json).toMatchObject({ author: "urn:li:organization:777" });
    await expect(
      run(
        {
          account,
          author: "organization",
          organizationId: "acme",
        },
        "News",
      ),
    ).rejects.toThrow("organization id");
  });

  it("explains a refusal, such as a missing permission", async () => {
    const account = await connectAccount({
      provider: "linkedin",
      id: "abc",
      name: "Ada L",
      extra: { personUrn: "urn:li:person:abc" },
    });

    net.routes["POST https://api.linkedin.com/rest/posts"] = () =>
      reply(
        {
          message: "Not enough permissions to access: partnerApiPostsExternal.CREATE",
          status: 403,
        },
        403,
      );
    await expect(run({ account }, "Hi")).rejects.toThrow("Posting failed (403): Not enough permissions");
  });
});

describe("escapeLittleText", () => {
  it("escapes every reserved character, backslashes first", () => {
    expect(escapeLittleText("a\\b|{c}@d[e](f)<g>#h*i_j~k")).toBe(
      "a\\\\b\\|\\{c\\}\\@d\\[e\\]\\(f\\)\\<g\\>\\#h\\*i\\_j\\~k",
    );
    expect(escapeLittleText("Plain text, ok.")).toBe("Plain text, ok.");
  });

  it("comments on a post as written, without a post's escapes", async () => {
    const account = await connectAccount({
      provider: "linkedin",
      id: "abc",
      name: "Ada L",
      extra: { personUrn: "urn:li:person:abc" },
    });

    net.routes["POST https://api.linkedin.com/rest/socialActions/"] = () =>
      reply({ commentUrn: "urn:li:comment:(urn:li:activity:71,90)" }, 201, { "x-restli-id": "90" });
    const result = await run(
      {
        account,
        action: "comment",
      },
      "Congrats (really)!",
      "urn:li:activity:71",
    );

    expect(JSON.parse(result.text)).toEqual({
      id: "urn:li:comment:(urn:li:activity:71,90)",
      url: "https://www.linkedin.com/feed/update/urn:li:activity:71/",
    });
    expect(net.calls[0].url).toBe("https://api.linkedin.com/rest/socialActions/urn%3Ali%3Aactivity%3A71/comments");
    expect(net.calls[0].json).toEqual({
      actor: "urn:li:person:abc",
      object: "urn:li:activity:71",
      message: { text: "Congrats (really)!" },
    });
    await expect(
      run(
        {
          account,
          action: "comment",
        },
        " ",
        "urn:li:activity:71",
      ),
    ).rejects.toThrow("The comment is empty");
  });

  it("replies to a comment as a company page", async () => {
    const account = await connectAccount({
      provider: "linkedin",
      id: "abc",
      name: "Ada L",
      extra: { personUrn: "urn:li:person:abc" },
    });

    net.routes["POST https://api.linkedin.com/rest/socialActions/"] = () => reply({}, 201, { "x-restli-id": "91" });
    const result = await run(
      {
        account,
        action: "comment",
        author: "organization",
        organizationId: "777",
      },
      "Thanks",
      "urn:li:comment:(urn:li:activity:71,90)",
    );

    expect(JSON.parse(result.text).id).toBe("urn:li:comment:(urn:li:activity:71,91)");
    expect(net.calls[0].url).toBe(
      "https://api.linkedin.com/rest/socialActions/urn%3Ali%3Acomment%3A%28urn%3Ali%3Aactivity%3A71%2C90%29/comments",
    );
    expect(net.calls[0].json).toEqual({
      actor: "urn:li:organization:777",
      object: "urn:li:activity:71",
      message: { text: "Thanks" },
      parentComment: "urn:li:comment:(urn:li:activity:71,90)",
    });
  });

  it("finds the post or comment in an address copied from LinkedIn", () => {
    const post = "https://www.linkedin.com/posts/ada_launch-activity-71-AbCd?utm_source=share";

    expect(commentTarget(post)).toEqual({ thread: "urn:li:activity:71" });
    expect(commentTarget("https://www.linkedin.com/feed/update/urn:li:share:72/")).toEqual({
      thread: "urn:li:share:72",
    });
    expect(
      commentTarget(
        "https://www.linkedin.com/feed/update/urn:li:activity:71?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A71%2C90%29",
      ),
    ).toEqual({
      thread: "urn:li:activity:71",
      parent: "urn:li:comment:(urn:li:activity:71,90)",
    });
    expect(() => commentTarget("https://example.com/100%")).toThrow("Give the post or comment");
  });
});
