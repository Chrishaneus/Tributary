// OAuth sign-ins for remote MCP servers that need one. The settings page starts a sign-in: the server's
// sign-in page opens in the browser, which comes back to /api/mcp-oauth/callback with a code. Tokens are
// kept in mcp-oauth.json next to the MCP servers file (readable only by its owner) and refreshed as
// needed; they never go to the browser. A run that needs a new sign-in fails with a message to sign in
// under Settings, since a run can't open a sign-in page.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { configPath } from "#lib/server/mcp/config.ts";

/** What's kept for one server's sign-in. */
interface SignIn {
  /** The server address it's for; a sign-in for another address doesn't count. */
  url: string;
  redirectUrl: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  codeVerifier?: string;
  /** The state of a sign-in that's under way, and when it started. */
  state?: string;
  startedAt?: number;
}

/** How long a sign-in that's been started may take to finish. */
const SIGN_IN_MINUTES = 10;

export const oauthFile = () => path.join(path.dirname(configPath()), "mcp-oauth.json");

async function readAll(): Promise<Record<string, SignIn>> {
  try {
    const raw: unknown = JSON.parse(await readFile(oauthFile(), "utf8"));
    return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, SignIn>) : {};
  } catch {
    return {};
  }
}

// Changes are made one at a time, so two token refreshes can't lose each other's writes.
let queue: Promise<unknown> = Promise.resolve();

/** Changes one server's sign-in (undefined removes it) and writes the file whole. */
function update(name: string, change: (current: SignIn | undefined) => SignIn | undefined): Promise<void> {
  const next = queue.then(async () => {
    const all = await readAll();
    const changed = change(all[name]);
    if (changed) all[name] = changed;
    else delete all[name];
    const file = oauthFile();
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
      await rename(temp, file);
    } catch (err) {
      await rm(temp, { force: true });
      throw err;
    }
  });
  queue = next.catch(() => {});
  return next;
}

async function entryFor(name: string, url: string): Promise<SignIn | undefined> {
  const entry = (await readAll())[name];
  return entry?.url === url ? entry : undefined;
}

/** Whether the server has a sign-in with tokens for this address. */
export async function isSignedIn(name: string, url: string): Promise<boolean> {
  return Boolean((await entryFor(name, url))?.tokens);
}

/** The SDK's view of one server's stored sign-in. */
class StoredSignIn implements OAuthClientProvider {
  constructor(
    private readonly name: string,
    private readonly url: string,
    private readonly redirect: string,
    /** Set while signing in from the settings page; a run has none and can't sign in again. */
    private readonly onRedirect?: (authorizationUrl: URL) => void,
  ) {}

  private change(patch: Partial<SignIn>) {
    return update(this.name, (current) => ({
      ...(current?.url === this.url ? current : {}),
      url: this.url,
      redirectUrl: this.redirect,
      ...patch,
    }));
  }

  get redirectUrl() {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Tributary",
      redirect_uris: [this.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  async state() {
    const state = randomBytes(24).toString("base64url");
    await this.change({ state, startedAt: Date.now() });
    return state;
  }

  async clientInformation() {
    return (await entryFor(this.name, this.url))?.client;
  }

  async saveClientInformation(client: OAuthClientInformationMixed) {
    await this.change({ client });
  }

  async tokens() {
    return (await entryFor(this.name, this.url))?.tokens;
  }

  async saveTokens(tokens: OAuthTokens) {
    await this.change({ tokens });
  }

  redirectToAuthorization(authorizationUrl: URL) {
    if (!this.onRedirect) {
      throw new Error(`Sign in to the MCP server "${this.name}" again: Settings → MCP servers → Sign in.`);
    }
    this.onRedirect(authorizationUrl);
  }

  async saveCodeVerifier(codeVerifier: string) {
    await this.change({ codeVerifier });
  }

  async codeVerifier() {
    const verifier = (await entryFor(this.name, this.url))?.codeVerifier;
    if (!verifier) throw new Error("The sign-in has no code verifier; start it again.");
    return verifier;
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all") return update(this.name, () => undefined);
    if (scope === "client") return this.change({ client: undefined, tokens: undefined });
    if (scope === "tokens") return this.change({ tokens: undefined });
    if (scope === "verifier") return this.change({ codeVerifier: undefined });
  }
}

/**
 * The sign-in a connection to the server uses, if it has one: tokens are sent and refreshed through it.
 */
export async function signInFor(name: string, url: string): Promise<OAuthClientProvider | undefined> {
  const entry = await entryFor(name, url);
  return entry?.tokens ? new StoredSignIn(name, url, entry.redirectUrl) : undefined;
}

/**
 * Starts signing in to a server. Returns the address of its sign-in page to open, or nothing when the
 * stored tokens still work.
 */
export async function startSignIn(
  name: string,
  url: string,
  redirectUrl: string,
  fetchFn: FetchLike,
): Promise<{ authorizationUrl?: string }> {
  let authorizationUrl: string | undefined;
  const provider = new StoredSignIn(name, url, redirectUrl, (u) => (authorizationUrl = u.href));
  // A sign-in for another address, or with another way back, starts afresh.
  const current = (await readAll())[name];
  if (current && (current.url !== url || current.redirectUrl !== redirectUrl)) await update(name, () => undefined);
  const result = await auth(provider, { serverUrl: url, fetchFn });
  return result === "REDIRECT" ? { authorizationUrl } : {};
}

/** Finishes a sign-in with the code the server's sign-in page sent back. Returns the server's name. */
export async function finishSignIn(state: string, code: string, fetchFn: FetchLike): Promise<string> {
  const all = await readAll();
  const found = Object.entries(all).find(
    ([, e]) => e.state === state && Date.now() - (e.startedAt ?? 0) < SIGN_IN_MINUTES * 60_000,
  );
  if (!found) throw new Error("This sign-in isn't known or took too long. Start it again from the settings.");
  const [name, entry] = found;
  const provider = new StoredSignIn(name, entry.url, entry.redirectUrl);
  await auth(provider, { serverUrl: entry.url, authorizationCode: code, fetchFn });
  await update(name, (e) => e && { ...e, state: undefined, startedAt: undefined, codeVerifier: undefined });
  return name;
}

/** Forgets a server's sign-in. */
export async function signOut(name: string): Promise<void> {
  await update(name, () => undefined);
}

/** Sign-ins follow a server that's renamed, and go when it's removed. */
export async function moveSignIn(from: string, to: string | undefined): Promise<void> {
  const entry = (await readAll())[from];
  if (!entry) return;
  await update(from, () => undefined);
  if (to) await update(to, () => entry);
}
