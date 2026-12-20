import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finishSignIn, isSignedIn, moveSignIn, oauthFile, signInFor, signOut } from "#lib/server/mcp/oauth.ts";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "mcp-oauth-"));
  process.env.MCP_CONFIG = path.join(dir, "mcp.json");
});
afterAll(async () => {
  delete process.env.MCP_CONFIG;
  await rm(dir, { recursive: true, force: true });
});

const unusedFetch = async () => {
  throw new Error("no network in this test");
};

describe("MCP OAuth sign-ins", () => {
  it("keeps tokens next to the servers file, readable only by its owner, for the address they're for", async () => {
    expect(oauthFile()).toBe(path.join(dir, "mcp-oauth.json"));
    expect(await signInFor("a", "https://a.example/mcp")).toBeUndefined();

    // A finished sign-in, as the SDK leaves it.
    const tokens = { access_token: "at", token_type: "bearer" };
    await writeFile(
      oauthFile(),
      JSON.stringify({ a: { url: "https://a.example/mcp", redirectUrl: "http://x/cb", tokens } }),
    );
    expect(await isSignedIn("a", "https://a.example/mcp")).toBe(true);
    expect(await isSignedIn("a", "https://other.example/mcp")).toBe(false);
    const provider = await signInFor("a", "https://a.example/mcp");
    expect(await provider?.tokens()).toEqual(tokens);
    // A run can't open a sign-in page.
    expect(() => provider?.redirectToAuthorization(new URL("https://a.example/authorize"))).toThrow(
      'Sign in to the MCP server "a" again',
    );

    await provider?.saveTokens({ access_token: "new", token_type: "bearer" });
    expect((await stat(oauthFile())).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(oauthFile(), "utf8")).a.tokens.access_token).toBe("new");
  });

  it("follows a renamed server, and forgets removed ones and sign-outs", async () => {
    await moveSignIn("a", "b");
    expect(await isSignedIn("a", "https://a.example/mcp")).toBe(false);
    expect(await isSignedIn("b", "https://a.example/mcp")).toBe(true);
    await signOut("b");
    expect(await isSignedIn("b", "https://a.example/mcp")).toBe(false);
  });

  it("refuses to finish a sign-in it didn't start", async () => {
    await expect(finishSignIn("made-up", "code", unusedFetch)).rejects.toThrow("This sign-in isn't known");
  });
});
