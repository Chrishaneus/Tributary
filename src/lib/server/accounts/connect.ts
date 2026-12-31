// Connecting a social account: the settings page starts a sign-in, the network's sign-in page opens in the
// browser, and it comes back to /api/accounts/callback with a code, which is swapped for tokens here.
// Tokens are refreshed when they're about to expire; a run that needs the person to sign in again fails
// with a message saying so, since a run can't open a sign-in page.
import { createHash, randomBytes } from "node:crypto";
import type { AccountProvider, ProviderStatus } from "#lib/common/accounts.ts";
import { PROVIDERS, type ProviderFetch, type ProviderSpec, type TokenSet } from "#lib/server/accounts/providers.ts";
import { accountKey, getAccount, updateAccount, type StoredAccount } from "#lib/server/accounts/store.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { ensureEnvLoaded, SECRET_PREFIX } from "#lib/server/security/secrets.ts";

/** How long a started sign-in may take. */
const SIGN_IN_MS = 10 * 60 * 1000;
/** Tokens this close to expiring are refreshed first. */
const REFRESH_MARGIN_MS = 60 * 1000;

const secretNames = (p: AccountProvider): [string, string] => {
  const id = p.toUpperCase();
  return [`${SECRET_PREFIX}${id}_CLIENT_ID`, `${SECRET_PREFIX}${id}_CLIENT_SECRET`];
};

/** The app's ID and secret for a network, from the environment; throws naming what's missing. */
function appCredentials(spec: ProviderSpec): {
  clientId: string;
  clientSecret: string;
} {
  ensureEnvLoaded();
  const [idName, secretName] = secretNames(spec.id);
  const clientId = process.env[idName];
  const clientSecret = process.env[secretName];
  if (!clientId || !clientSecret) {
    throw new Error(
      `To connect ${spec.name}, set ${idName} and ${secretName} in .env to your ${spec.name} app's ID and secret.`,
    );
  }

  return { clientId, clientSecret };
}

export function providerStatuses(): ProviderStatus[] {
  ensureEnvLoaded();
  return Object.values(PROVIDERS).map((spec) => {
    const secrets = secretNames(spec.id);
    return {
      id: spec.id,
      name: spec.name,
      configured: secrets.every((name) => Boolean(process.env[name])),
      ...(spec.optionalScopes ? { optional: { id: spec.optionalScopes.id, label: spec.optionalScopes.label } } : {}),
      secrets,
      note: spec.note,
    };
  });
}

/** A fetch with the app's network rules. */
const policed =
  (policy: NetPolicy, signal?: AbortSignal): ProviderFetch =>
  (url, init = {}) =>
    guardedFetch(
      url,
      {
        method: init.method ?? "GET",
        headers: init.headers ?? {},
        body: init.body,
        signal: signal ?? AbortSignal.timeout(30_000),
      },
      policy,
    );

/** Sign-ins under way, by state. Kept in memory: a restart in the middle means starting again. */
const pending = new Map<
  string,
  {
    provider: AccountProvider;
    verifier?: string;
    redirectUri: string;
    startedAt: number;
  }
>();

/** Starts connecting an account; returns the network's sign-in address to open. */
export function startConnect(provider: AccountProvider, redirectUri: string, withOptional = false): string {
  const spec = PROVIDERS[provider];
  const { clientId } = appCredentials(spec);
  for (const [state, p] of pending) if (Date.now() - p.startedAt > SIGN_IN_MS) pending.delete(state);

  const state = randomBytes(24).toString("base64url");
  const verifier = spec.pkce ? randomBytes(48).toString("base64url") : undefined;
  pending.set(state, { provider, verifier, redirectUri, startedAt: Date.now() });

  const params = new URLSearchParams({
    [spec.clientIdParam]: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: [...spec.scopes, ...(withOptional ? (spec.optionalScopes?.scopes ?? []) : [])].join(spec.scopeSeparator),
    state,
    ...spec.extraAuthorizeParams,
    ...(verifier
      ? { code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }
      : {}),
  });

  return `${spec.authorizeUrl}?${params}`;
}

/** Asks the network's token address for tokens, authenticating the app the way the network wants. */
async function tokenRequest(
  spec: ProviderSpec,
  form: Record<string, string>,
  fetch: ProviderFetch,
): Promise<{
  tokens: TokenSet;
  reply: Record<string, unknown>;
}> {
  const { clientId, clientSecret } = appCredentials(spec);
  let response: Response;
  if (spec.clientAuth === "query") {
    const params = new URLSearchParams({ ...form, client_id: clientId, client_secret: clientSecret });
    response = await fetch(`${spec.tokenUrl}?${params}`);
  } else {
    const body = new URLSearchParams(
      spec.clientAuth === "body" ? { ...form, [spec.clientIdParam]: clientId, client_secret: clientSecret } : form,
    );
    const headers: Record<string, string> = {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    };
    if (spec.clientAuth === "basic") {
      headers.authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
    }

    response = await fetch(spec.tokenUrl, { method: "POST", headers, body: body.toString() });
  }

  const text = await response.text();
  let reply: Record<string, unknown> = {};
  try {
    reply = JSON.parse(text);
  } catch {
    // Not JSON.
  }

  if (!response.ok || typeof reply.access_token !== "string") {
    const reason =
      reply.error_description ?? (reply.error as { message?: string })?.message ?? reply.error ?? text.slice(0, 200);
    // The secret must never show, even if a network quotes the request back.
    throw new Error(
      `${spec.name} refused the sign-in (${response.status}): ${String(reason).replaceAll(clientSecret, "[the app secret]")}`,
    );
  }

  return {
    reply,
    tokens: {
      accessToken: reply.access_token,
      ...(typeof reply.refresh_token === "string" ? { refreshToken: reply.refresh_token } : {}),
      ...(typeof reply.expires_in === "number" ? { expiresAt: Date.now() + reply.expires_in * 1000 } : {}),
    },
  };
}

/** Finishes a sign-in from the callback: gets tokens and the account, and keeps them. Returns its name. */
export async function finishConnect(
  state: string,
  code: string,
  policy: NetPolicy,
): Promise<{
  provider: string;
  name: string;
}> {
  const started = pending.get(state);
  pending.delete(state);

  if (!started || Date.now() - started.startedAt > SIGN_IN_MS) {
    throw new Error("This sign-in has expired or was already used. Start again from Settings.");
  }

  const spec = PROVIDERS[started.provider];
  const fetch = policed(policy);
  const { tokens: first, reply } = await tokenRequest(
    spec,
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: started.redirectUri,
      ...(started.verifier ? { code_verifier: started.verifier } : {}),
    },
    fetch,
  );

  const tokens = spec.finishTokens ? await spec.finishTokens(first, { fetch, ...appCredentials(spec) }) : first;
  const identity = await spec.identify(tokens, fetch, reply);
  await updateAccount(accountKey(spec.id, identity.id), () => ({
    ...identity,
    provider: spec.id,
    tokens,
    connectedAt: new Date().toISOString(),
  }));

  return { provider: spec.name, name: identity.name };
}

export async function disconnectAccount(key: string): Promise<void> {
  await updateAccount(key, () => undefined);
}

/**
 * The account's access token, refreshed first when it's about to expire. Throws, telling the person to
 * reconnect under Settings, when it can't be renewed.
 */
export async function accessToken(
  key: string,
  policy: NetPolicy,
  // Kept for callers; a refresh is shared by every caller, so it uses its own time limit instead.
  _signal?: AbortSignal,
): Promise<{
  account: StoredAccount;
  token: string;
}> {
  const account = await getAccount(key);
  if (!account) {
    throw new Error("That account isn't connected any more. Connect it under Settings, then choose it in the node.");
  }

  if (fresh(account)) return { account, token: account.tokens.accessToken };

  // One refresh per account at a time: networks that rotate refresh tokens (TikTok, X) refuse the old one
  // once it's been used, so a second refresh at the same moment would fail.
  let pending = refreshing.get(key);
  if (!pending) {
    pending = refresh(key, policy).finally(() => refreshing.delete(key));
    refreshing.set(key, pending);
  }

  return pending;
}

/** Refreshes under way, by account. */
const refreshing = new Map<
  string,
  Promise<{
    account: StoredAccount;
    token: string;
  }>
>();

const fresh = (account: StoredAccount) =>
  !account.tokens.expiresAt || account.tokens.expiresAt - Date.now() > REFRESH_MARGIN_MS;

async function refresh(
  key: string,
  policy: NetPolicy,
): Promise<{
  account: StoredAccount;
  token: string;
}> {
  // Read again: a refresh that just finished has already stored new tokens.
  const account = await getAccount(key);
  if (!account) throw new Error("That account isn't connected any more. Connect it under Settings.");

  const { tokens } = account;
  if (fresh(account)) return { account, token: tokens.accessToken };

  const spec = PROVIDERS[account.provider];
  if (!tokens.refreshToken) {
    throw new Error(`The ${spec.name} sign-in for ${account.name} has expired. Reconnect it under Settings.`);
  }

  let refreshed: TokenSet;
  try {
    ({ tokens: refreshed } = await tokenRequest(
      spec,
      { grant_type: "refresh_token", refresh_token: tokens.refreshToken },
      policed(policy),
    ));
  } catch (err) {
    throw new Error(
      `Couldn't renew the ${spec.name} sign-in for ${account.name}; reconnect it under Settings. (${(err as Error).message})`,
      { cause: err },
    );
  }

  // Some networks (TikTok, X) send a new refresh token each time, and the old one stops working.
  const next: TokenSet = { ...refreshed, refreshToken: refreshed.refreshToken ?? tokens.refreshToken };
  await updateAccount(key, (current) => (current ? { ...current, tokens: next } : current));

  return { account: { ...account, tokens: next }, token: next.accessToken };
}

/** A failed call to a network, with its parsed reply for networks that put error codes there. */
export class AccountCallError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly data: Record<string, unknown>,
  ) {
    super(message);
  }
}

/**
 * Calls a network as an account, with the app's network rules. A failed call throws with the network's
 * message, and the token never shows, even if the network quotes the request back.
 */
export async function accountCall({
  token,
  url,
  init,
  policy,
  signal,
  what,
}: {
  token: string;
  url: string;
  init: {
    method?: string;
    headers?: Record<string, string>;
    json?: unknown;
    form?: Record<string, string>;
  };
  policy: NetPolicy;
  signal: AbortSignal;
  what: string;
}): Promise<{
  response: Response;
  data: Record<string, unknown>;
}> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: "application/json",
    ...init.headers,
  };

  let body: string | undefined;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form).toString();
  }

  const response = await guardedFetch(url, { method: init.method ?? "GET", headers, body, signal }, policy);
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // Not JSON.
  }

  if (!response.ok) {
    const error = data.error as { message?: string } | string | undefined;
    const detail =
      (typeof error === "object" ? error?.message : error) ??
      (data.detail as string) ??
      (data.message as string) ??
      text.slice(0, 200);

    const hint =
      response.status === 401 ? " The sign-in may have been revoked; reconnect the account under Settings." : "";
    throw new AccountCallError(
      `${what} failed (${response.status}): ${String(detail).replaceAll(token, "[the token]")}.${hint}`.replace(
        /\.\./g,
        ".",
      ),
      response.status,
      data,
    );
  }

  return { response, data };
}
