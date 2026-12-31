import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { LinkedInConfig } from "#lib/common/types.ts";
import { escapeLittleText, runLinkedIn } from "#lib/server/nodes/social/linkedin.ts";
import { connectAccount, fakeNetwork, open, reply, signal } from "#lib/testing/social.ts";

const net = fakeNetwork();
const run = (
  patch: Partial<LinkedInConfig>,
  text: string,
) =>
  runLinkedIn({
    config: { ...NODE_DEFAULTS.linkedin.config, ...patch },
    filled: { text },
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
});
