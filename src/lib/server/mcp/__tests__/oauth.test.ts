import {
  finishSignIn,
  isSignedIn,
  moveSignIn,
  oauthFile,
  sharingRenewals,
  signInFor,
  signOut,
} from "#lib/server/mcp/oauth.ts";
import type { HttpServer } from "#lib/server/mcp/types.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import {
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

beforeAll(async () => {
  process.env.MCP_CONFIG = path.join(testFolder, "mcp.json");
});

const server = (
  url: string,
  oauth?: HttpServer["oauth"],
): HttpServer => ({
  type: "http",
  url,
  headers: {},
  ...(oauth ? { oauth } : {}),
});

const SERVER = server("https://a.example/mcp");

const unusedFetch = async () => {
  throw new Error("no network in this test");
};

describe("MCP OAuth sign-ins", () => {
  it("keeps tokens next to the servers file, readable only by its owner, for the address they're for", async () => {
    expect(oauthFile()).toBe(path.join(testFolder, "mcp-oauth.json"));
    expect(await signInFor("a", SERVER)).toBeUndefined();

    // A finished sign-in, as the SDK leaves it.
    const tokens = { access_token: "at", token_type: "bearer" };

    await writeFile(
      oauthFile(),
      JSON.stringify({ a: { url: "https://a.example/mcp", redirectUrl: "http://x/cb", tokens } }),
    );
    expect(await isSignedIn("a", SERVER)).toBe(true);
    expect(await isSignedIn("a", server("https://other.example/mcp"))).toBe(false);

    const provider = await signInFor("a", SERVER);

    expect(await provider?.tokens()).toEqual(tokens);

    // A run can't open a sign-in page.
    expect(() => provider?.redirectToAuthorization(new URL("https://a.example/authorize"))).toThrow(
      'Sign in to the MCP server "a" again',
    );

    await provider?.saveTokens({
      access_token: "new",
      token_type: "bearer",
    });
    expect((await stat(oauthFile())).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(oauthFile(), "utf8")).a.tokens.access_token).toBe("new");
  });

  it("follows a renamed server, and forgets removed ones and sign-outs", async () => {
    await moveSignIn("a", "b");
    expect(await isSignedIn("a", SERVER)).toBe(false);
    expect(await isSignedIn("b", SERVER)).toBe(true);
    await signOut("b");
    expect(await isSignedIn("b", SERVER)).toBe(false);
  });

  it("uses the client ID and secret from the server's settings, and keeps only the ID with the tokens", async () => {
    process.env.SECRET_TEST_OAUTH_CLIENT = "s3cret";
    const tokens = { access_token: "at", token_type: "bearer" };

    await writeFile(
      oauthFile(),
      JSON.stringify({ c: { url: SERVER.url, redirectUrl: "http://x/cb", clientId: "app-1", tokens } }),
    );

    const withApp = server(SERVER.url, {
      clientId: "app-1",
      clientSecret: "{{secret.TEST_OAUTH_CLIENT}}",
      scope: "read",
    });

    // A sign-in made with another client ID (or none) doesn't count.
    expect(await isSignedIn("c", SERVER)).toBe(false);
    expect(await isSignedIn("c", server(SERVER.url, { clientId: "app-2" }))).toBe(false);
    expect(await isSignedIn("c", withApp)).toBe(true);

    const provider = (await signInFor("c", withApp))!;

    expect(provider.clientMetadata.scope).toBe("read");
    expect(await provider.clientInformation()).toEqual({
      client_id: "app-1",
      client_secret: "s3cret",
    });

    // The SDK stamps the client with its sign-in service; the secret isn't written down.
    await provider.saveClientInformation!({
      client_id: "app-1",
      client_secret: "s3cret",
      issuer: "https://as.example",
    });

    const saved = await readFile(oauthFile(), "utf8");

    expect(saved).not.toContain("s3cret");
    expect(JSON.parse(saved).c.client).toEqual({
      client_id: "app-1",
      issuer: "https://as.example",
    });
    expect(await provider.clientInformation()).toEqual({
      client_id: "app-1",
      client_secret: "s3cret",
      issuer: "https://as.example",
    });
    delete process.env.SECRET_TEST_OAUTH_CLIENT;
  });

  it("renews an expired token once for calls made at the same moment, and keeps the new one", async () => {
    const url = "https://renew.example/mcp";
    const json = (
      body: object,
      status = 200,
    ) => Response.json(body, { status });
    let valid = "r1";
    let renewed = 0;
    // Like many sign-in services, it takes each refresh token once.
    const service = async (
      address: string | URL,
      init?: RequestInit,
    ) => {
      const { pathname } = new URL(address);
      if (pathname === "/token") {
        const given = new URLSearchParams(String(init?.body)).get("refresh_token");

        await new Promise((resolve) => setTimeout(resolve, 20));
        if (given !== valid) {
          return json({ error: "invalid_grant" }, 400);
        }

        valid = `r${++renewed + 1}`;
        return json({
          access_token: `a${renewed + 1}`,
          token_type: "bearer",
          refresh_token: valid,
        });
      }

      if (pathname.startsWith("/.well-known/oauth-authorization-server")) {
        return json({
          issuer: "https://renew.example",
          authorization_endpoint: "https://renew.example/authorize",
          token_endpoint: "https://renew.example/token",
          response_types_supported: ["code"],
        });
      }

      return json({}, 404);
    };

    await writeFile(
      oauthFile(),
      JSON.stringify({
        r: {
          url,
          redirectUrl: "http://x/cb",
          client: { client_id: "c" },
          tokens: { access_token: "a1", token_type: "bearer", refresh_token: "r1" },
        },
      }),
    );

    const provider = (await signInFor("r", server(url)))!;
    const renew = async (delay: number) => {
      await new Promise((resolve) => setTimeout(resolve, delay));

      return auth(provider, {
        serverUrl: url,
        fetchFn: sharingRenewals(service),
      });
    };

    expect(await Promise.all([0, 0, 5, 10].map(renew))).toEqual(Array(4).fill("AUTHORIZED"));
    expect(renewed).toBe(1);
    expect((await provider.tokens())?.access_token).toBe("a2");
  });

  it("keeps tokens that another process renewed when its own renewal is refused", async () => {
    const provider = (await signInFor("r", server("https://renew.example/mcp")))!;
    const stored = JSON.parse(await readFile(oauthFile(), "utf8"));

    await provider.tokens();
    stored.r.tokens = { access_token: "theirs", token_type: "bearer", refresh_token: "r9" };
    await writeFile(oauthFile(), JSON.stringify(stored));

    await provider.invalidateCredentials?.("tokens");
    expect((await provider.tokens())?.access_token).toBe("theirs");

    // Refused again, so it's these that don't work.
    await provider.invalidateCredentials?.("tokens");
    expect(await provider.tokens()).toBeUndefined();
  });

  it("refuses to finish a sign-in it didn't start", async () => {
    await expect(finishSignIn("made-up", "code", unusedFetch)).rejects.toThrow("This sign-in isn't known");
  });
});
