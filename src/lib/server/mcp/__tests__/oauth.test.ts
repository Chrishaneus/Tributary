import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HttpServer } from "#lib/server/mcp/types.ts";
import { finishSignIn, isSignedIn, moveSignIn, oauthFile, signInFor, signOut } from "#lib/server/mcp/oauth.ts";

let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), "mcp-oauth-"));
  process.env.MCP_CONFIG = path.join(folder, "mcp.json");
});
afterAll(async () => {
  delete process.env.MCP_CONFIG;
  await rm(folder, {
    recursive: true,
    force: true,
  });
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
    expect(oauthFile()).toBe(path.join(folder, "mcp-oauth.json"));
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

  it("refuses to finish a sign-in it didn't start", async () => {
    await expect(finishSignIn("made-up", "code", unusedFetch)).rejects.toThrow("This sign-in isn't known");
  });
});
