import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  accessToken,
  accountCall,
  finishConnect,
  providerStatuses,
  startConnect,
} from "#lib/server/accounts/connect.ts";
import { accountKey, listAccounts, updateAccount } from "#lib/server/accounts/store.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const REDIRECT = "http://localhost:3000/api/accounts/callback";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

let calls: Call[] = [];
/** Fake network answers, by the start of the URL. */
let routes: [string, (call: Call) => Response][] = [];

const reply = (
  data: unknown,
  status = 200,
) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "accounts-"));
  process.env.ACCOUNTS_FILE = path.join(temporaryFolder, "accounts.json");

  for (const id of ["X", "META", "REDDIT", "LINKEDIN", "TIKTOK", "MICROSOFT"]) {
    process.env[`SECRET_${id}_CLIENT_ID`] = `${id.toLowerCase()}-client-id`;
    process.env[`SECRET_${id}_CLIENT_SECRET`] = `${id.toLowerCase()}-client-secret-value`;
  }
});

afterAll(async () => {
  delete process.env.ACCOUNTS_FILE;

  for (const id of ["X", "META", "REDDIT", "LINKEDIN", "TIKTOK", "MICROSOFT"]) {
    delete process.env[`SECRET_${id}_CLIENT_ID`];
    delete process.env[`SECRET_${id}_CLIENT_SECRET`];
  }

  await rm(temporaryFolder, {
    recursive: true,
    force: true,
  });
});

beforeEach(() => {
  calls = [];
  routes = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: (init?.headers as Record<string, string>) ?? {},
      body: init?.body as string | undefined,
    };

    calls.push(call);
    const route = routes.find(([prefix]) => call.url.startsWith(prefix));
    if (!route) {
      throw new Error(`No fake for ${call.method} ${call.url}`);
    }

    return route[1](call);
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(process.env.ACCOUNTS_FILE!, { force: true });
});

const stateOf = (url: string) => new URL(url).searchParams.get("state")!;
const form = (call: Call) => Object.fromEntries(new URLSearchParams(call.body ?? ""));

describe("starting a connection", () => {
  it("asks X for a sign-in with PKCE and its scopes", () => {
    const url = new URL(startConnect("x", REDIRECT));

    expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "x-client-id",
      response_type: "code",
      redirect_uri: REDIRECT,
      scope: "tweet.read tweet.write users.read offline.access",
      code_challenge_method: "S256",
    });
    expect(url.searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  });

  it("uses each network's own form: TikTok's client_key, Reddit's permanent duration", () => {
    const tiktok = new URL(startConnect("tiktok", REDIRECT)).searchParams;

    expect(tiktok.get("client_key")).toBe("tiktok-client-id");
    expect(tiktok.get("scope")).toBe("user.info.basic,video.publish");
    expect(tiktok.has("code_challenge")).toBe(false);
    expect(new URL(startConnect("reddit", REDIRECT)).searchParams.get("duration")).toBe("permanent");
  });

  it("asks for LinkedIn's company page permission only when chosen", () => {
    expect(new URL(startConnect("linkedin", REDIRECT)).searchParams.get("scope")).toBe(
      "openid profile w_member_social",
    );
    expect(new URL(startConnect("linkedin", REDIRECT, true)).searchParams.get("scope")).toBe(
      "openid profile w_member_social w_organization_social",
    );
    expect(providerStatuses().find((status) => status.id === "linkedin")?.optional).toEqual({
      id: "organizations",
      label: "with company pages",
    });
  });

  it("asks Meta for Messenger permissions only when connecting with Messenger", () => {
    const scopes = (withOptional: boolean) =>
      new URL(startConnect("meta", REDIRECT, withOptional)).searchParams.get("scope")!.split(",");

    expect(scopes(false)).not.toContain("pages_messaging");
    expect(scopes(true)).toEqual(
      expect.arrayContaining(["pages_show_list", "pages_messaging", "pages_manage_metadata"]),
    );
  });

  it("says which secrets to set when a network's app isn't set up", () => {
    const saved = process.env.SECRET_LINKEDIN_CLIENT_SECRET;

    delete process.env.SECRET_LINKEDIN_CLIENT_SECRET;
    expect(() => startConnect("linkedin", REDIRECT)).toThrow(
      "To connect LinkedIn, set SECRET_LINKEDIN_CLIENT_ID and SECRET_LINKEDIN_CLIENT_SECRET in .env",
    );
    expect(providerStatuses().find((status) => status.id === "linkedin")).toMatchObject({ configured: false });
    process.env.SECRET_LINKEDIN_CLIENT_SECRET = saved;
  });
});

describe("finishing a connection", () => {
  it("swaps X's code for tokens with Basic auth and the PKCE verifier, and keeps the account", async () => {
    const authorize = new URL(startConnect("x", REDIRECT));

    routes = [
      [
        "https://api.x.com/2/oauth2/token",
        () =>
          reply({
            access_token: "x-access-1",
            refresh_token: "x-refresh-1",
            expires_in: 7200,
          }),
      ],
      ["https://api.x.com/2/users/me", () => reply({ data: { id: "42", username: "tributary" } })],
    ];
    expect(await finishConnect(stateOf(authorize.href), "the-code", open)).toEqual({
      provider: "X",
      name: "@tributary",
    });

    const token = calls[0];

    expect(token.headers.authorization).toBe(
      `Basic ${Buffer.from("x-client-id:x-client-secret-value").toString("base64")}`,
    );

    const body = form(token);

    expect(body).toMatchObject({
      grant_type: "authorization_code",
      code: "the-code",
      redirect_uri: REDIRECT,
    });

    // The verifier matches the challenge sent with the sign-in.
    expect(createHash("sha256").update(body.code_verifier).digest("base64url")).toBe(
      authorize.searchParams.get("code_challenge"),
    );
    expect(calls[1].headers.authorization).toBe("Bearer x-access-1");

    // The browser's list has no tokens; the file has them, readable only by its owner.
    expect(await listAccounts()).toEqual([
      { key: "x:42", provider: "x", name: "@tributary", expiresAt: expect.any(Number), refreshable: true },
    ]);

    const file = await readFile(process.env.ACCOUNTS_FILE!, "utf8");

    expect(file).toContain("x-refresh-1");
    expect((await stat(process.env.ACCOUNTS_FILE!)).mode & 0o777).toBe(0o600);
  });

  it("gets Meta's long-lived token and the Pages with their Instagram accounts", async () => {
    const state = stateOf(startConnect("meta", REDIRECT));

    routes = [
      [
        "https://graph.facebook.com/v27.0/oauth/access_token",
        (call) =>
          new URL(call.url).searchParams.get("grant_type") === "fb_exchange_token"
            ? reply({
                access_token: "meta-long",
                expires_in: 5_184_000,
              })
            : reply({
                access_token: "meta-short",
                expires_in: 3600,
              }),
      ],
      [
        "https://graph.facebook.com/v27.0/me",
        () =>
          reply({
            id: "u1",
            name: "Ada",
          }),
      ],
      [
        "https://graph.facebook.com/v27.0/u1/accounts",
        () =>
          reply({
            data: [
              {
                id: "p1",
                name: "Acme",
                access_token: "page-token-1",
                instagram_business_account: { id: "ig1", username: "acme" },
              },
              { id: "p2", name: "Side", access_token: "page-token-2" },
            ],
          }),
      ],
    ];

    await finishConnect(state, "c", open);

    // The code swap is a GET with the app's ID and secret in the query, as Meta documents.
    expect(new URL(calls[0].url).searchParams.get("client_secret")).toBe("meta-client-secret-value");
    expect(calls[0].method).toBe("GET");
    expect(new URL(calls[1].url).searchParams.get("fb_exchange_token")).toBe("meta-short");

    const [account] = await listAccounts();

    expect(account).toMatchObject({
      key: "meta:u1",
      name: "Ada",
      refreshable: false,
      pages: [
        { id: "p1", name: "Acme", instagram: { id: "ig1", username: "acme" } },
        { id: "p2", name: "Side" },
      ],
    });

    expect(JSON.stringify(account)).not.toContain("page-token");
  });

  it("sends LinkedIn's and TikTok's app secrets in the form", async () => {
    routes = [
      [
        "https://www.linkedin.com/oauth/v2/accessToken",
        () =>
          reply({
            access_token: "li-token",
            expires_in: 5_184_000,
          }),
      ],
      [
        "https://api.linkedin.com/v2/userinfo",
        () =>
          reply({
            sub: "abc",
            name: "Ada L",
          }),
      ],
    ];
    await finishConnect(stateOf(startConnect("linkedin", REDIRECT)), "c", open);
    expect(form(calls[0])).toMatchObject({
      client_id: "linkedin-client-id",
      client_secret: "linkedin-client-secret-value",
    });
    expect(calls[0].headers.authorization).toBeUndefined();

    routes = [
      [
        "https://open.tiktokapis.com/v2/oauth/token/",
        () =>
          reply({
            access_token: "tt-a",
            refresh_token: "tt-r",
            expires_in: 86400,
            open_id: "oid",
          }),
      ],
      [
        "https://open.tiktokapis.com/v2/user/info/",
        () => reply({ data: { user: { open_id: "oid", display_name: "Ada TT" } } }),
      ],
    ];

    calls = [];
    await finishConnect(stateOf(startConnect("tiktok", REDIRECT)), "c", open);
    expect(form(calls[0])).toMatchObject({
      client_key: "tiktok-client-id",
      client_secret: "tiktok-client-secret-value",
    });
    expect((await listAccounts()).map((account) => account.key)).toEqual(["linkedin:abc", "tiktok:oid"]);
  });

  it("refuses an unknown or used state, and never shows the app secret", async () => {
    await expect(finishConnect("made-up", "c", open)).rejects.toThrow("expired or was already used");
    const state = stateOf(startConnect("reddit", REDIRECT));

    routes = [
      [
        "https://www.reddit.com/api/v1/access_token",
        (call) => reply({ error: `bad client ${call.headers.authorization} reddit-client-secret-value` }, 401),
      ],
    ];
    const error = await finishConnect(state, "c", open).catch((error: Error) => error.message);

    expect(error).toMatch(/^Reddit refused the sign-in \(401\)/);
    expect(error).not.toContain("reddit-client-secret-value");
    await expect(finishConnect(state, "c", open)).rejects.toThrow("already used");
  });
});

describe("tokens when a node runs", () => {
  const store = (
    expiresAt: number,
    refreshToken?: string,
  ) =>
    updateAccount(accountKey("x", "42"), () => ({
      provider: "x",
      id: "42",
      name: "@tributary",
      connectedAt: "2026-12-01T00:00:00Z",
      tokens: { accessToken: "old-access", expiresAt, ...(refreshToken ? { refreshToken } : {}) },
    }));

  it("uses a token that's still good as it is", async () => {
    await store(Date.now() + 3_600_000, "r1");
    expect((await accessToken("x:42", open)).token).toBe("old-access");
    expect(calls).toEqual([]);
  });

  it("refreshes one about to expire, keeping the new refresh token", async () => {
    await store(Date.now() + 10_000, "r1");
    routes = [
      [
        "https://api.x.com/2/oauth2/token",
        () =>
          reply({
            access_token: "new-access",
            refresh_token: "r2",
            expires_in: 7200,
          }),
      ],
    ];
    expect((await accessToken("x:42", open)).token).toBe("new-access");
    expect(form(calls[0])).toEqual({
      grant_type: "refresh_token",
      refresh_token: "r1",
    });
    expect(await readFile(process.env.ACCOUNTS_FILE!, "utf8")).toContain('"refreshToken": "r2"');
  });

  it("renews once when several runs need the same account at the same moment", async () => {
    await store(Date.now() + 10_000, "r1");

    // X refuses a refresh token once it's been used, as the second of two refreshes would find.
    let used = false;

    routes = [
      [
        "https://api.x.com/2/oauth2/token",
        () => {
          if (used) {
            return reply({ error: "invalid_grant" }, 400);
          }

          used = true;
          return reply({
            access_token: "new-access",
            refresh_token: "r2",
            expires_in: 7200,
          });
        },
      ],
    ];
    const tokens = await Promise.all([1, 2, 3].map(() => accessToken("x:42", open)));

    expect(tokens.map((token) => token.token)).toEqual(["new-access", "new-access", "new-access"]);
    expect(calls.filter((call) => call.url.includes("oauth2/token"))).toHaveLength(1);

    // Later callers find the new token stored, and don't renew again.
    expect((await accessToken("x:42", open)).token).toBe("new-access");
  });

  it("asks to reconnect when a token can't be renewed", async () => {
    await store(Date.now() - 1000);
    await expect(accessToken("x:42", open)).rejects.toThrow(
      "The X sign-in for @tributary has expired. Reconnect it under Settings.",
    );
    await store(Date.now() - 1000, "r1");
    routes = [["https://api.x.com/2/oauth2/token", () => reply({ error: "invalid_grant" }, 400)]];
    await expect(accessToken("x:42", open)).rejects.toThrow(
      "Couldn't renew the X sign-in for @tributary; reconnect it under Settings.",
    );
    await expect(accessToken("x:gone", open)).rejects.toThrow("That account isn't connected any more.");
  });
});

describe("accountCall", () => {
  it("sends the token, and keeps it out of an error that quotes it", async () => {
    routes = [
      [
        "https://api.example.test/",
        (call) => reply({ error: { message: `token ${call.headers.authorization} refused` } }, 403),
      ],
    ];
    const error = await accountCall({
      token: "secret-token-123",
      url: "https://api.example.test/x",
      init: {},
      policy: open,
      signal: AbortSignal.timeout(5000),
      what: "Posting",
    }).catch((error: Error) => error.message);

    expect(error).toBe("Posting failed (403): token Bearer [the token] refused.");
  });
});

describe("Microsoft Teams accounts", () => {
  afterEach(() => {
    delete process.env.MICROSOFT_TENANT;
  });

  it("signs in to work accounts, or to the directory in MICROSOFT_TENANT, with PKCE", () => {
    const url = new URL(startConnect("microsoft", REDIRECT));

    expect(url.origin + url.pathname).toBe("https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize");
    expect(url.searchParams.get("scope")).toBe(
      "offline_access User.Read Team.ReadBasic.All Channel.ReadBasic.All ChannelMessage.Send ChatMessage.Send Chat.Read",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(new URL(startConnect("microsoft", REDIRECT, true)).searchParams.get("scope")).toMatch(
      / ChannelMessage\.Read\.All$/,
    );
    process.env.MICROSOFT_TENANT = "contoso.onmicrosoft.com";
    expect(new URL(startConnect("microsoft", REDIRECT)).pathname).toBe(
      "/contoso.onmicrosoft.com/oauth2/v2.0/authorize",
    );
  });

  it("finishes with the secret and verifier in the form, and keeps the new refresh token on renewal", async () => {
    routes = [
      [
        "https://login.microsoftonline.com/organizations/oauth2/v2.0/token",
        (call) =>
          form(call).grant_type === "refresh_token"
            ? reply({
                access_token: "ms-a2",
                refresh_token: "ms-r2",
                expires_in: 3600,
              })
            : reply({
                access_token: "ms-a1",
                refresh_token: "ms-r1",
                expires_in: 3600,
              }),
      ],
      [
        "https://graph.microsoft.com/v1.0/me",
        () =>
          reply({
            id: "guid-1",
            displayName: "Ada Lovelace",
            userPrincipalName: "ada@contoso.com",
          }),
      ],
    ];
    const started = startConnect("microsoft", REDIRECT);

    await expect(finishConnect(stateOf(started), "code-1", open)).resolves.toEqual({
      provider: "Microsoft Teams",
      name: "Ada Lovelace (ada@contoso.com)",
    });
    expect(form(calls[0])).toMatchObject({
      grant_type: "authorization_code",
      client_id: "microsoft-client-id",
      client_secret: "microsoft-client-secret-value",
      code_verifier: expect.any(String),
    });
    expect(calls[1].headers.authorization).toBe("Bearer ms-a1");

    await updateAccount(
      "microsoft:guid-1",
      (account) => account && { ...account, tokens: { ...account.tokens, expiresAt: Date.now() } },
    );
    calls = [];
    expect((await accessToken("microsoft:guid-1", open)).token).toBe("ms-a2");
    expect(form(calls[0])).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "ms-r1",
    });
    expect(await readFile(process.env.ACCOUNTS_FILE!, "utf8")).toContain("ms-r2");
  });
});
