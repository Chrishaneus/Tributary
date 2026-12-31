// How each social network's sign-in (OAuth 2.0 authorization code) works. The app's ID and secret for a
// network come from secrets: SECRET_<ID>_CLIENT_ID and SECRET_<ID>_CLIENT_SECRET, such as
// SECRET_X_CLIENT_ID. Details checked against each network's documentation in December 2026.
import type { AccountProvider } from "#lib/common/accounts.ts";

/** Meta's Graph API version; Meta keeps each version for about two years. */
export const GRAPH_VERSION = "v27.0";
/** LinkedIn's API version (Linkedin-Version header); LinkedIn retires each about a year after release. */
export const LINKEDIN_VERSION = "202607";

/** What a sign-in returned, as the app keeps it. */
export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Milliseconds since 1970; absent when the network didn't say (such as a Page token that doesn't expire). */
  expiresAt?: number;
}

/** Who signed in, and what the nodes need later. */
export interface Identity {
  /** The account's id on the network, unique per network. */
  id: string;
  /** What the settings and node lists show, such as "@tributary" or "Acme (Page)". */
  name: string;
  /** Network-specific values, such as Meta's Pages and their tokens or LinkedIn's person URN. */
  extra?: Record<string, unknown>;
}

/** A call the provider makes to the network, with the app's network rules. */
export type ProviderFetch = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<Response>;

export interface ProviderSpec {
  id: AccountProvider;
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  /** Permissions a network grants only to approved apps, asked for only when chosen in the settings. */
  optionalScopes?: {
    id: string;
    label: string;
    scopes: string[];
  };
  scopeSeparator: " " | ",";
  /** The name of the app's ID in requests: OAuth's client_id, or TikTok's client_key. */
  clientIdParam: "client_id" | "client_key";
  /**
   * How the app proves itself when getting a token: an HTTP Basic header, form fields, or (Meta) query
   * parameters on a GET.
   */
  clientAuth: "basic" | "body" | "query";
  /** Whether the sign-in uses PKCE (a code challenge). */
  pkce: boolean;
  extraAuthorizeParams?: Record<string, string>;
  /** Turns the token reply into the token set to keep, such as Meta's swap for a long-lived token. */
  finishTokens?: (
    tokens: TokenSet,
    context: {
      fetch: ProviderFetch;
      clientId: string;
      clientSecret: string;
    },
  ) => Promise<TokenSet>;
  /** Who signed in. */
  identify: (tokens: TokenSet, fetch: ProviderFetch, reply: Record<string, unknown>) => Promise<Identity>;
  /** Shown in the settings, such as what the network needs before posting works. */
  note: string;
}

const json = async (response: Response, what: string): Promise<Record<string, unknown>> => {
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON.
  }

  if (!response.ok) {
    const error = data.error as { message?: string } | string | undefined;
    const message = typeof error === "object" ? error?.message : error;
    throw new Error(`${what} failed (${response.status}): ${message ?? text.slice(0, 200)}`);
  }

  return data;
};

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/**
 * The Microsoft Entra directory to sign in to: MICROSOFT_TENANT, such as the directory's id or
 * contoso.onmicrosoft.com, or "organizations" (any work or school account) when unset. Teams has no
 * personal accounts.
 */
const microsoftTenant = () => encodeURIComponent(process.env.MICROSOFT_TENANT?.trim() || "organizations");

export const PROVIDERS: Record<AccountProvider, ProviderSpec> = {
  meta: {
    id: "meta",
    name: "Facebook and Instagram",
    authorizeUrl: `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`,
    tokenUrl: `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`,
    scopes: [
      "pages_show_list",
      "pages_read_engagement",
      "pages_manage_posts",
      "pages_read_user_engagement",
      "instagram_basic",
      "instagram_content_publish",
      "instagram_manage_comments",
    ],
    // Messenger needs permissions Meta grants only after reviewing the app for them.
    optionalScopes: { id: "messenger", label: "with Messenger", scopes: ["pages_messaging", "pages_manage_metadata"] },
    scopeSeparator: ",",
    clientIdParam: "client_id",
    clientAuth: "query",
    pkce: false,
    // A sign-in's token lasts hours; swap it for a long-lived one (about 60 days). Page tokens made from
    // a long-lived token don't expire.
    async finishTokens(tokens, { fetch, clientId, clientSecret }) {
      const params = new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: clientId,
        client_secret: clientSecret,
        fb_exchange_token: tokens.accessToken,
      });

      const data = await json(
        await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?${params}`),
        "Getting a long-lived token",
      );
      return {
        accessToken: String(data.access_token),
        ...(typeof data.expires_in === "number" ? { expiresAt: Date.now() + data.expires_in * 1000 } : {}),
      };
    },
    async identify(tokens, fetch) {
      const me = await json(
        await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/me?fields=id,name`, {
          headers: bearer(tokens.accessToken),
        }),
        "Reading the account",
      );

      const pages = await json(
        await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${me.id}/accounts?fields=id,name,access_token,instagram_business_account{id,username}`,
          { headers: bearer(tokens.accessToken) },
        ),
        "Listing the account's Pages",
      );

      const list = ((pages.data as Record<string, unknown>[]) ?? []).map((p) => {
        const ig = p.instagram_business_account as
          | {
              id?: string;
              username?: string;
            }
          | undefined;
        return {
          id: String(p.id),
          name: String(p.name),
          accessToken: String(p.access_token),
          ...(ig?.id ? { instagram: { id: ig.id, username: ig.username ?? "" } } : {}),
        };
      });

      return { id: String(me.id), name: String(me.name), extra: { pages: list } };
    },
    note: "Needs a Meta app with Facebook Login, and a role on each Page. Instagram accounts must be business or creator accounts linked to a Page. For Messenger, use Connect with Messenger.",
  },
  x: {
    id: "x",
    name: "X",
    authorizeUrl: "https://x.com/i/oauth2/authorize",
    tokenUrl: "https://api.x.com/2/oauth2/token",
    scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
    scopeSeparator: " ",
    clientIdParam: "client_id",
    clientAuth: "basic",
    pkce: true,
    async identify(tokens, fetch) {
      const me = await json(
        await fetch("https://api.x.com/2/users/me", { headers: bearer(tokens.accessToken) }),
        "Reading the account",
      );
      const user = me.data as {
        id: string;
        username: string;
      };
      return { id: user.id, name: `@${user.username}` };
    },
    note: "Needs an X developer app (OAuth 2.0, Web App type). Posting and reading may need a paid API plan.",
  },
  reddit: {
    id: "reddit",
    name: "Reddit",
    authorizeUrl: "https://www.reddit.com/api/v1/authorize",
    tokenUrl: "https://www.reddit.com/api/v1/access_token",
    scopes: ["identity", "submit", "read"],
    scopeSeparator: " ",
    clientIdParam: "client_id",
    clientAuth: "basic",
    pkce: false,
    // "permanent" gets a refresh token; access tokens last an hour.
    extraAuthorizeParams: { duration: "permanent" },
    async identify(tokens, fetch) {
      const me = await json(
        // Reddit asks every app to name itself in its User-Agent.
        await fetch("https://oauth.reddit.com/api/v1/me", {
          headers: { ...bearer(tokens.accessToken), "user-agent": "web:tributary:1.0" },
        }),
        "Reading the account",
      );
      return { id: String(me.id ?? me.name), name: `u/${me.name}` };
    },
    note: "Needs a Reddit app (type: web app); Reddit now approves new apps by hand.",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    scopes: ["openid", "profile", "w_member_social"],
    optionalScopes: { id: "organizations", label: "with company pages", scopes: ["w_organization_social"] },
    scopeSeparator: " ",
    clientIdParam: "client_id",
    clientAuth: "body",
    pkce: false,
    async identify(tokens, fetch) {
      const me = await json(
        await fetch("https://api.linkedin.com/v2/userinfo", { headers: bearer(tokens.accessToken) }),
        "Reading the account",
      );
      return { id: String(me.sub), name: String(me.name ?? me.sub), extra: { personUrn: `urn:li:person:${me.sub}` } };
    },
    note: "Needs a LinkedIn app with Sign In with LinkedIn and Share on LinkedIn. Tokens last 60 days; reconnect after that. Posting as a company page needs LinkedIn's approval for w_organization_social.",
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    authorizeUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    scopes: ["user.info.basic", "video.publish"],
    scopeSeparator: ",",
    clientIdParam: "client_key",
    clientAuth: "body",
    pkce: false,
    async identify(tokens, fetch, reply) {
      const info = await json(
        await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", {
          headers: bearer(tokens.accessToken),
        }),
        "Reading the account",
      );

      const user = (
        info.data as
          | {
              user?: {
                open_id?: string;
                display_name?: string;
              };
            }
          | undefined
      )?.user;

      const id = String(user?.open_id ?? reply.open_id);
      return { id, name: user?.display_name ?? id };
    },
    note: "Needs a TikTok app with Login Kit and the Content Posting API. Until TikTok has reviewed the app, videos can only be posted privately.",
  },
  microsoft: {
    id: "microsoft",
    name: "Microsoft Teams",
    // Read when a sign-in starts, after .env is loaded.
    get authorizeUrl() {
      return `https://login.microsoftonline.com/${microsoftTenant()}/oauth2/v2.0/authorize`;
    },
    get tokenUrl() {
      return `https://login.microsoftonline.com/${microsoftTenant()}/oauth2/v2.0/token`;
    },
    // offline_access gets a refresh token. None of these needs an administrator's consent.
    scopes: [
      "offline_access",
      "User.Read",
      "Team.ReadBasic.All",
      "Channel.ReadBasic.All",
      "ChannelMessage.Send",
      "ChatMessage.Send",
      "Chat.Read",
    ],
    // Reading a channel's messages needs a permission only an administrator can consent to.
    optionalScopes: {
      id: "channel-messages",
      label: "with reading channel messages",
      scopes: ["ChannelMessage.Read.All"],
    },
    scopeSeparator: " ",
    clientIdParam: "client_id",
    clientAuth: "body",
    pkce: true,
    async identify(tokens, fetch) {
      const me = await json(
        await fetch("https://graph.microsoft.com/v1.0/me?$select=id,displayName,userPrincipalName", {
          headers: bearer(tokens.accessToken),
        }),
        "Reading the account",
      );
      return { id: String(me.id), name: `${me.displayName} (${me.userPrincipalName})` };
    },
    note: "Needs an app registered in Microsoft Entra ID (a web app with a client secret and these delegated Microsoft Graph permissions); work or school accounts only. Set MICROSOFT_TENANT to your directory to keep other directories out. Reading channel messages needs an administrator's consent.",
  },
};
