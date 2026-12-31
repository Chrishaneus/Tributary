// Signs in to Google Cloud as a service account, from its JSON key, without Google's SDK: a JWT signed
// with the key is exchanged at the key's token address for an access token (to call Google's APIs) or
// an ID token (to call a Cloud Run service or Cloud Function that requires sign-in).
import { createSign } from "node:crypto";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";

export const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  private_key_id?: string;
  project_id?: string;
  token_uri: string;
}

/**
 * Reads a service account key from a secret's value: the JSON file's text, or the same text in base64
 * (easier to keep on one line in .env). Error messages never include the value.
 */
export function parseServiceAccountKey(value: string, secretName: string): ServiceAccountKey {
  const text = value.trim().startsWith("{") ? value : Buffer.from(value, "base64").toString("utf8");
  let key: Partial<ServiceAccountKey> & { type?: string };
  try {
    key = JSON.parse(text);
  } catch {
    throw new Error(`SECRET_${secretName} isn't a service account's JSON key (or that key in base64).`);
  }

  if (key.type !== "service_account" || !key.client_email || !key.private_key) {
    throw new Error(
      `SECRET_${secretName} isn't a service account key: it needs "type": "service_account", client_email and private_key.`,
    );
  }

  return { ...key, token_uri: key.token_uri || "https://oauth2.googleapis.com/token" } as ServiceAccountKey;
}

const base64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

/** A JWT asking for an access token with `scope`, or an ID token for `audience`. */
export function signedAssertion(
  key: ServiceAccountKey,
  claim: { scope: string } | { target_audience: string },
  now = Math.floor(Date.now() / 1000),
): string {
  const header = { alg: "RS256", typ: "JWT", ...(key.private_key_id ? { kid: key.private_key_id } : {}) };
  const claims = { iss: key.client_email, aud: key.token_uri, iat: now, exp: now + 3600, ...claim };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  let signature: Buffer;
  try {
    signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key);
  } catch {
    throw new Error("The service account's private_key couldn't sign: check that the key was copied whole.");
  }

  return `${unsigned}.${base64url(signature)}`;
}

/** Tokens by account, kind and scope or audience, kept until a minute before they expire. */
const cache = new Map<
  string,
  {
    token: string;
    expires: number;
  }
>();

/** Forgets every token (for tests). */
export function clearGoogleTokens() {
  cache.clear();
}

/** A token for the account: an access token for `scope`, or an ID token for `audience`. */
export async function googleToken({
  key,
  want,
  signal,
  policy,
}: {
  key: ServiceAccountKey;
  want: { scope: string } | { audience: string };
  signal: AbortSignal;
  policy: NetPolicy;
}): Promise<string> {
  const cacheKey = JSON.stringify([key.client_email, key.token_uri, want]);
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.token;

  const claim = "scope" in want ? { scope: want.scope } : { target_audience: want.audience };
  const response = await guardedFetch(
    key.token_uri,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: signedAssertion(key, claim),
      }).toString(),
      signal,
    },
    policy,
  );

  const text = await response.text();
  let data: {
    access_token?: string;
    id_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  try {
    data = JSON.parse(text);
  } catch {
    data = {};
  }

  const token = "scope" in want ? data.access_token : data.id_token;
  if (!response.ok || !token) {
    const reason = data.error_description || data.error || text.slice(0, 200);
    throw new Error(
      `Google refused the service account's sign-in (${response.status}): ${reason}. Check that the key is current and not deleted.`,
    );
  }

  const lifetime = (data.expires_in ?? 3600) * 1000;
  cache.set(cacheKey, { token, expires: Date.now() + lifetime - 60_000 });

  return token;
}
