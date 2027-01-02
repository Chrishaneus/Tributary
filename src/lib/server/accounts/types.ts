import type { AccountProvider } from "#lib/common/types";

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

export interface StoredAccount extends Identity {
  provider: AccountProvider;
  tokens: TokenSet;
  connectedAt: string;
}

/** What a node sends to a network as a connected account. */
export interface AccountRequest {
  method?: string;
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string>;
  /** A form with a file, or a file by itself. */
  upload?: FormData | Uint8Array<ArrayBuffer>;
}
