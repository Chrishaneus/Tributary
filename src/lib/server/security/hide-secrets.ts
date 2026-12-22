import { ensureEnvLoaded, SECRET_PREFIX } from "#lib/server/security/secrets.ts";

/** Shorter values aren't hidden: they'd match ordinary text, and they aren't worth stealing anyway. */
const MIN_LENGTH = 6;

/**
 * The text forms a secret's value can come back in: as it is, URL-encoded, and for a URL with a
 * password (SMTP, Postgres), the password on its own, since a server's error may quote just that.
 */
function formsOf(value: string): string[] {
  const forms = new Set([value, encodeURIComponent(value)]);
  try {
    const url = new URL(value);
    if (url.password) {
      forms.add(url.password);
      forms.add(decodeURIComponent(url.password));
    }
  } catch {
    // Not a URL.
  }
  return [...forms].filter((form) => form.length >= MIN_LENGTH);
}

/**
 * Returns a function that replaces every SECRET_ value in a text with "[secret NAME]". The values are
 * read once, when it's made, from `env` (by default the environment and .env).
 */
export function secretHider(env: Record<string, string | undefined> = process.env): (text: string) => string {
  if (env === process.env) ensureEnvLoaded();
  const forms = Object.entries(env)
    .filter(([key, value]) => key.startsWith(SECRET_PREFIX) && value)
    .flatMap(([key, value]) =>
      formsOf(value!).map((form) => ({ form, label: `[secret ${key.slice(SECRET_PREFIX.length)}]` })),
    )
    // Longest first, so a password inside a URL doesn't break up the URL's own replacement.
    .sort((a, b) => b.form.length - a.form.length);
  if (!forms.length) return (text) => text;
  return (text) => {
    let result = text;
    for (const { form, label } of forms) {
      if (result.includes(form)) result = result.split(form).join(label);
    }
    return result;
  };
}

/** A copy of `value` with secrets hidden in every string inside it. */
export function hideSecretsIn<T>(value: T, hide: (text: string) => string): T {
  if (typeof value === "string") return hide(value) as T;
  if (Array.isArray(value)) return value.map((item) => hideSecretsIn(item, hide)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideSecretsIn(v, hide)])) as T;
  }
  return value;
}

/** An error message with secrets hidden, for routes that send errors straight back. */
export const hideSecrets = (text: string) => secretHider()(text);
