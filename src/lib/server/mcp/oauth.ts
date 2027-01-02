// OAuth sign-ins for remote MCP servers that need one. The settings page starts a sign-in: the server's
// sign-in page opens in the browser, which comes back to /api/mcp-oauth/callback with a code. Tokens are
// kept in mcp-oauth.json next to the MCP servers file (readable only by its owner) and refreshed as
// needed; they never go to the browser. A run that needs a new sign-in fails with a message to sign in
// under Settings, since a run can't open a sign-in page.
// Servers that let apps register themselves get Tributary registered on the first sign-in. Others need an
// app registered by hand, whose client ID (and secret, if it has one) the server's "oauth" settings give.
import { configPath, loadServers } from "#lib/server/mcp/config.ts";
import type {
  HttpServer,
  McpSignIn,
  McpSignInTarget,
} from "#lib/server/mcp/types.ts";
import { fillSecrets } from "#lib/server/security";
import { JsonMapFile } from "#lib/server/storage/json-map-file.ts";
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import { randomBytes } from "node:crypto";
import path from "node:path";

/** How long a sign-in that's been started may take to finish. */
const SIGN_IN_MINUTES = 10;

export const oauthFile = () => path.join(path.dirname(configPath()), "mcp-oauth.json");

const signIns = new JsonMapFile<McpSignIn>(oauthFile, "MCP sign-ins");
const readAll = () => signIns.readAll();

/** Changes one server's sign-in (undefined removes it) and writes the file whole. */
const update = (
  name: string,
  change: (current: McpSignIn | undefined) => McpSignIn | undefined,
) => signIns.update(name, change);

/** Whether a stored sign-in is for the server as it's set up now: its address and client ID. */
const matches = (
  entry: McpSignIn | undefined,
  server: McpSignInTarget,
): entry is McpSignIn => entry?.url === server.url && entry.clientId === server.oauth?.clientId;

async function entryFor(
  name: string,
  server: McpSignInTarget,
): Promise<McpSignIn | undefined> {
  const entry = (await readAll())[name];
  return matches(entry, server) ? entry : undefined;
}

/** Whether the server has a sign-in with tokens for its address and client ID. */
export async function isSignedIn(
  name: string,
  server: McpSignInTarget,
): Promise<boolean> {
  return Boolean((await entryFor(name, server))?.tokens);
}

/** How long the answer to a renewal is kept, for calls that read the old token just before the new one was saved. */
const RENEWAL_KEPT_MS = 60_000;

/** Renewals under way or just done, by sign-in service and token. */
const renewals = new Map<
  string,
  Promise<{
    status: number;
    headers: [string, string][];
    body: string;
  }>
>();

/**
 * A fetch that renews a token once, however many calls find it expired at the same moment. Many sign-in services take
 * each refresh token only once, so a second renewal would fail, and can even end the whole sign-in.
 */
export const sharingRenewals =
  (fetchFn: FetchLike): FetchLike =>
  async (
    url,
    init,
  ) => {
    const form = init?.body instanceof URLSearchParams ? init.body : undefined;
    if (form?.get("grant_type") !== "refresh_token") {
      return fetchFn(url, init);
    }

    const key = JSON.stringify([String(url), form.get("refresh_token")]);
    let renewal = renewals.get(key);
    if (!renewal) {
      renewal = fetchFn(url, init).then(async (response) => ({
        status: response.status,
        headers: [...response.headers],
        body: await response.text(),
      }));
      renewals.set(key, renewal);
      void renewal.then(
        ({ status }) => setTimeout(() => renewals.delete(key), status < 400 ? RENEWAL_KEPT_MS : 0).unref(),
        () => renewals.delete(key),
      );
    }

    const { body, ...answer } = await renewal;

    return new Response(body, answer);
  };

/** The SDK's view of one server's stored sign-in. */
class StoredSignIn implements OAuthClientProvider {
  /** The refresh token the SDK got last, to tell whether that's the one that was refused. */
  private given: string | undefined;

  constructor(
    private readonly options: {
      name: string;
      server: HttpServer;
      redirect: string;
      /** Set while signing in from the settings page; a run has none and can't sign in again. */
      onRedirect?: (authorizationUrl: URL) => void;
    },
  ) {}

  private change(patch: Partial<McpSignIn>) {
    return update(this.options.name, (current) => ({
      ...(matches(current, this.options.server) ? current : {}),
      url: this.options.server.url,
      redirectUrl: this.options.redirect,
      clientId: this.options.server.oauth?.clientId,
      ...patch,
    }));
  }

  get redirectUrl() {
    return this.options.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Tributary",
      redirect_uris: [this.options.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(this.options.server.oauth?.scope ? { scope: this.options.server.oauth.scope } : {}),
    };
  }

  async state() {
    const state = randomBytes(24).toString("base64url");

    await this.change({
      state,
      startedAt: Date.now(),
    });
    return state;
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const stored = (await entryFor(this.options.name, this.options.server))?.client;
    const app = this.options.server.oauth;
    if (!app) {
      return stored;
    }

    // The secret is read from the settings (and the environment) each time, never kept with the tokens.
    return {
      client_id: app.clientId,
      ...(app.clientSecret ? { client_secret: fillSecrets(app.clientSecret) } : {}),
      // The sign-in service it was first used with, so its tokens aren't sent to another.
      ...(stored?.client_id === app.clientId && stored.issuer ? { issuer: stored.issuer } : {}),
    };
  }

  async saveClientInformation(client: OAuthClientInformationMixed) {
    await this.change({
      client: this.options.server.oauth ? { client_id: client.client_id, issuer: client.issuer } : client,
    });
  }

  async tokens() {
    const tokens = (await entryFor(this.options.name, this.options.server))?.tokens;

    this.given = tokens?.refresh_token;

    return tokens;
  }

  async saveTokens(tokens: OAuthTokens) {
    await this.change({ tokens });
  }

  redirectToAuthorization(authorizationUrl: URL) {
    if (!this.options.onRedirect) {
      throw new Error(`Sign in to the MCP server "${this.options.name}" again: Settings → MCP servers → Sign in.`);
    }

    this.options.onRedirect(authorizationUrl);
  }

  async saveCodeVerifier(codeVerifier: string) {
    await this.change({ codeVerifier });
  }

  async codeVerifier() {
    const verifier = (await entryFor(this.options.name, this.options.server))?.codeVerifier;
    if (!verifier) {
      throw new Error("The sign-in has no code verifier; start it again.");
    }

    return verifier;
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all") {
      return update(this.options.name, () => undefined);
    }

    if (scope === "client") {
      return this.change({
        client: undefined,
        tokens: undefined,
      });
    }

    if (scope === "tokens") {
      // Another process of the app, such as the MCP server, may have renewed them meanwhile: those still work.
      const current = (await entryFor(this.options.name, this.options.server))?.tokens;
      const isNewer = this.given !== undefined && current !== undefined && current.refresh_token !== this.given;

      return isNewer ? undefined : this.change({ tokens: undefined });
    }

    if (scope === "verifier") {
      return this.change({ codeVerifier: undefined });
    }
  }
}

/**
 * The sign-in a connection to the server uses, if it has one: tokens are sent and refreshed through it.
 */
export async function signInFor(
  name: string,
  server: HttpServer,
): Promise<OAuthClientProvider | undefined> {
  const entry = await entryFor(name, server);
  return entry?.tokens
    ? new StoredSignIn({
        name,
        server,
        redirect: entry.redirectUrl,
      })
    : undefined;
}

/**
 * Starts signing in to a server. Returns the address of its sign-in page to open, or nothing when the
 * stored tokens still work.
 */
export async function startSignIn({
  name,
  server,
  redirectUrl,
  fetchFn,
}: {
  name: string;
  server: HttpServer;
  redirectUrl: string;
  fetchFn: FetchLike;
}): Promise<{ authorizationUrl?: string }> {
  let authorizationUrl: string | undefined;
  const provider = new StoredSignIn({
    name,
    server,
    redirect: redirectUrl,
    onRedirect: (url) => (authorizationUrl = url.href),
  });
  // A sign-in for another address or client ID, or with another way back, starts afresh.
  const current = (await readAll())[name];
  if (
    current &&
    (!matches(current, server) || current.redirectUrl !== redirectUrl)
  ) {
    await update(name, () => undefined);
  }

  const result = await auth(provider, {
    serverUrl: server.url,
    scope: server.oauth?.scope,
    fetchFn,
  });

  return result === "REDIRECT" ? { authorizationUrl } : {};
}

/** Finishes a sign-in with the code the server's sign-in page sent back. Returns the server's name. */
export async function finishSignIn(
  state: string,
  code: string,
  fetchFn: FetchLike,
): Promise<string> {
  const all = await readAll();
  const found = Object.entries(all).find(
    ([, entry]) => entry.state === state && Date.now() - (entry.startedAt ?? 0) < SIGN_IN_MINUTES * 60_000,
  );
  if (!found) {
    throw new Error("This sign-in isn't known or took too long. Start it again from the settings.");
  }

  const [name, entry] = found;
  const server = (await loadServers())[name];
  if (server?.type !== "http" || !matches(entry, server)) {
    throw new Error(`The settings of the MCP server "${name}" changed during the sign-in. Start it again.`);
  }

  const provider = new StoredSignIn({
    name,
    server,
    redirect: entry.redirectUrl,
  });

  await auth(provider, {
    serverUrl: server.url,
    authorizationCode: code,
    fetchFn,
  });
  await update(name, (entry) => entry && { ...entry, state: undefined, startedAt: undefined, codeVerifier: undefined });

  return name;
}

/** Forgets a server's sign-in. */
export async function signOut(name: string): Promise<void> {
  await update(name, () => undefined);
}

/** Sign-ins follow a server that's renamed, and go when it's removed. */
export async function moveSignIn(
  from: string,
  to: string | undefined,
): Promise<void> {
  const entry = (await readAll())[from];
  if (!entry) {
    return;
  }

  await update(from, () => undefined);
  if (to) {
    await update(to, () => entry);
  }
}
