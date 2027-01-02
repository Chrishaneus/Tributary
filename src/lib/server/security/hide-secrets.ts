import { SECRET_PREFIX } from "#lib/common/constants";
import { ensureEnvLoaded } from "#lib/server/security/secrets.ts";

/** The app's own keys, which don't have the SECRET_ prefix. */
const APP_KEYS = new Set(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "MCP_TOKEN"]);

/** Shorter values aren't hidden: they'd match ordinary text, and they aren't worth stealing anyway. */
const MIN_LENGTH = 6;

/** Parts of a connection string that are secret on their own (Azure storage and Service Bus). */
const CONNECTION_STRING_KEYS = /(?:^|;)\s*(?:AccountKey|SharedAccessKey|SharedAccessSignature)=([^;]+)/gi;

/**
 * The text forms a secret's value can come back in: as it is, URL-encoded, and its secret parts on
 * their own, since a server's error may quote just one: a URL's password (SMTP, Postgres), a
 * connection string's key or SAS token (Azure), or a service account key's private key (Google Cloud).
 */
function formsOf(value: string): string[] {
  const forms = new Set([value, encodeURIComponent(value)]);
  const add = (part: string) => {
    forms.add(part);
    forms.add(encodeURIComponent(part));
  };
  try {
    const url = new URL(value);
    if (url.password) {
      forms.add(url.password);
      forms.add(decodeURIComponent(url.password));
    }
  } catch {
    // Not a URL.
  }

  for (const [, key] of value.matchAll(CONNECTION_STRING_KEYS)) {
    add(key.trim());
    // A SAS token's signature, which is what a server would quote.
    const itemSignal = new URLSearchParams(key.trim().replace(/^\?/, "")).get("sig");
    if (itemSignal) {
      add(itemSignal);
    }
  }

  if (value.trim().startsWith("{")) {
    try {
      const key = JSON.parse(value) as { private_key?: unknown };
      if (typeof key.private_key === "string") {
        add(key.private_key);
        // The base64 body of the PEM, in case only that is quoted.
        const body = key.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
        if (body) {
          add(body);
        }
      }
    } catch {
      // Not JSON.
    }
  }

  return [...forms].filter((form) => form.length >= MIN_LENGTH);
}

/**
 * Returns a function that replaces every SECRET_ value, and the app's own keys, in a text with "[secret NAME]". The values are
 * read once, when it's made, from `env` (by default the environment and .env).
 */
export function secretHider(env: Record<string, string | undefined> = process.env): (text: string) => string {
  if (env === process.env) {
    ensureEnvLoaded();
  }

  const forms = Object.entries(env)
    .filter(([key, value]) => (key.startsWith(SECRET_PREFIX) || APP_KEYS.has(key)) && value)
    .flatMap(([key, value]) =>
      formsOf(value!).map((form) => ({
        form,
        label: `[secret ${key.startsWith(SECRET_PREFIX) ? key.slice(SECRET_PREFIX.length) : key}]`,
      })),
    )
    // Longest first, so a password inside a URL doesn't break up the URL's own replacement.
    .sort((first, second) => second.form.length - first.form.length);
  if (!forms.length) {
    return (text) => text;
  }

  return (text) => {
    let result = text;
    for (const { form, label } of forms) {
      if (result.includes(form)) {
        result = result.split(form).join(label);
      }
    }

    return result;
  };
}

/** A copy of `value` with secrets hidden in every string inside it. */
export function hideSecretsIn<T>(
  value: T,
  hide: (text: string) => string,
): T {
  if (typeof value === "string") {
    return hide(value) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => hideSecretsIn(item, hide)) as T;
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, value]) => [key, hideSecretsIn(value, hide)])) as T;
  }

  return value;
}

/** An error message with secrets hidden, for routes that send errors straight back. */
export const hideSecrets = (text: string) => secretHider()(text);
