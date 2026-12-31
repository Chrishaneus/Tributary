import { afterEach, describe, expect, it, vi } from "vitest";
import { assertAllowed, BlockedUrlError, guardedFetch } from "#lib/server/security/network-guard.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";

const open: NetworkPolicy = { blockPrivate: false, allowedHosts: [] };
const strict: NetworkPolicy = { blockPrivate: true, allowedHosts: [] };
const resolvesTo = (address: string) => async () => [{ address }];

describe("assertAllowed", () => {
  it.each([
    "http://169.254.169.254/latest/meta-data",
    "http://[fe80::1]/",
    "http://metadata.google.internal/",
    "http://[::ffff:169.254.169.254]/",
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

  it("doesn't resolve hostnames when blocking is off", async () => {
    const lookup = vi.fn();

    await assertAllowed(new URL("https://example.com"), open, lookup);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("limits calls to the allowed hosts and their subdomains", async () => {
    const policy = { blockPrivate: false, allowedHosts: ["example.com"] };

    await expect(assertAllowed(new URL("https://api.example.com/x"), policy)).resolves.toBeUndefined();
    await expect(assertAllowed(new URL("https://example.com.evil.test"), policy)).rejects.toThrow(/HTTP_ALLOWED_HOSTS/);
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
        headers: { Authorization: "Bearer x", Accept: "text/plain" },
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
});
