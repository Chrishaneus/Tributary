import {
  assertAllowed,
  BlockedUrlError,
  guardedFetch,
  guardedLookup,
} from "#lib/server/security/network-guard.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const open: NetworkPolicy = { blockPrivate: false, allowedHosts: [] };
const strict: NetworkPolicy = { blockPrivate: true, allowedHosts: [] };
const resolvesTo = (address: string) => async () => [{ address, family: address.includes(":") ? 6 : 4 }];

describe("assertAllowed", () => {
  it.each([
    "http://169.254.169.254/latest/meta-data",
    "http://[fe80::1]/",
    "http://metadata.google.internal/",
    "http://metadata.google.internal./",
    "http://[::ffff:169.254.169.254]/",
    "http://[64:ff9b::169.254.169.254]/",
    "http://[fd00:ec2::254]/",
    "http://100.100.100.200/",
  ])("always refuses cloud metadata addresses: %s", async (url) => {
    await expect(assertAllowed(new URL(url), open)).rejects.toThrow(BlockedUrlError);
  });

  it("allows private addresses unless blocking is on", async () => {
    await expect(assertAllowed(new URL("http://127.0.0.1:8080"), open)).resolves.toBeUndefined();
    await expect(assertAllowed(new URL("http://10.1.2.3"), strict)).rejects.toThrow(/private or local/);
    await expect(assertAllowed(new URL("http://[::1]/"), strict)).rejects.toThrow(/private or local/);
  });

  it("resolves hostnames when blocking private addresses", async () => {
    await expect(assertAllowed(new URL("http://intranet.test"), strict, resolvesTo("192.168.1.5"))).rejects.toThrow(
      /private/,
    );
    await expect(
      assertAllowed(new URL("http://site.test"), strict, resolvesTo("93.184.216.34")),
    ).resolves.toBeUndefined();
    await expect(assertAllowed(new URL("http://sneaky.test"), strict, resolvesTo("169.254.169.254"))).rejects.toThrow(
      /link-local/,
    );
  });

  it("refuses names that resolve to a metadata address, whatever the settings", async () => {
    await expect(assertAllowed(new URL("http://sneaky.test"), open, resolvesTo("169.254.169.254"))).rejects.toThrow(
      /metadata/,
    );
    await expect(assertAllowed(new URL("http://intranet.test"), open, resolvesTo("10.0.0.5"))).resolves.toBeUndefined();
  });

  it("limits calls to the allowed hosts and their subdomains", async () => {
    const policy = { blockPrivate: false, allowedHosts: ["example.com"] };

    await expect(
      assertAllowed(new URL("https://api.example.com/x"), policy, resolvesTo("93.184.216.34")),
    ).resolves.toBeUndefined();
    await expect(assertAllowed(new URL("https://example.com.evil.test"), policy)).rejects.toThrow(/HTTP_ALLOWED_HOSTS/);
  });
});

describe("guardedLookup", () => {
  const lookupWith = (
    policy: NetworkPolicy,
    ...answers: string[]
  ) =>
    new Promise((resolve, reject) => {
      const lookup = guardedLookup(policy, async () => answers.map((address) => ({ address, family: 4 })));

      lookup("site.test", { all: true }, (error, found) => (error ? reject(error) : resolve(found)));
    });

  it("gives the connection the addresses it checked", async () => {
    expect(await lookupWith(strict, "93.184.216.34")).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it("refuses a name when any of its addresses isn't allowed", async () => {
    await expect(lookupWith(strict, "93.184.216.34", "127.0.0.1")).rejects.toThrow(/private or local/);
    await expect(lookupWith(open, "169.254.169.254")).rejects.toThrow(/metadata/);
  });
});

describe("guardedFetch", () => {
  afterEach(() => vi.restoreAllMocks());

  const redirect = (
    location: string,
    status = 302,
  ) =>
    new Response(null, {
      status,
      headers: { location },
    });

  it("checks every redirect hop", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(redirect("http://169.254.169.254/"));
    await expect(
      guardedFetch(
        "https://ok.test/",
        {
          method: "GET",
          headers: {},
          signal: new AbortController().signal,
        },
        open,
      ),
    ).rejects.toThrow(/link-local/);
  });

  it("drops credentials when a redirect leaves the site, and turns a 303 into a GET", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(redirect("https://other.test/next", 303))
      .mockResolvedValueOnce(new Response("done"));

    const response = await guardedFetch(
      "https://ok.test/",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer x",
          "PRIVATE-TOKEN": "x",
          "x-functions-key": "x",
          "X-Set-By-A-Node": "x",
          Accept: "text/plain",
        },
        body: "b",
        signal: new AbortController().signal,
      },
      open,
    );

    expect(await response.text()).toBe("done");
    const second = fetchMock.mock.calls[1][1]!;

    expect(second.method).toBe("GET");
    expect(second.body).toBeUndefined();
    expect(second.headers).toEqual({ Accept: "text/plain" });
  });

  it("stops after too many redirects", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => redirect("https://loop.test/"));
    await expect(
      guardedFetch(
        "https://loop.test/",
        {
          method: "GET",
          headers: {},
          signal: new AbortController().signal,
        },
        open,
      ),
    ).rejects.toThrow(/after 5 redirects/);
  });

  it("checks the address a name resolves to when it connects", async () => {
    const server = createServer((_request, response) => response.end("inside"));

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const url = `http://localhost:${(server.address() as AddressInfo).port}/`;
    const get = (policy: NetworkPolicy) =>
      guardedFetch(
        url,
        {
          method: "GET",
          headers: {},
          signal: new AbortController().signal,
        },
        policy,
      );
    try {
      expect(await (await get(open)).text()).toBe("inside");
      await expect(get(strict)).rejects.toThrow(BlockedUrlError);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
