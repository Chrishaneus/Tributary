import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

export const SESSION_COOKIE = "workflow_session";
export const SESSION_DAYS = 30;

const key = (password: string) => createHash("sha256").update(`session-key:${password}`).digest();
const sign = (
  password: string,
  expires: number,
) => createHmac("sha256", key(password)).update(String(expires)).digest("base64url");

/** A session value: its expiry time and a signature that only someone who knows the password can make. */
export function createSession(
  password: string,
  now = Date.now(),
): {
  value: string;
  expires: Date;
} {
  const expires = now + SESSION_DAYS * 24 * 60 * 60 * 1000;
  return { value: `${expires}.${sign(password, expires)}`, expires: new Date(expires) };
}

/** Checks a session value. Changing the password ends every session. */
export function isValidSession(
  password: string,
  value: string | undefined,
  now = Date.now(),
): boolean {
  if (!value) {
    return false;
  }

  const [expiresText, signature] = value.split(".");
  const expires = Number(expiresText);
  if (
    !Number.isFinite(expires) ||
    expires < now ||
    !signature
  ) {
    return false;
  }

  return safeEqual(signature, sign(password, expires));
}

/** Compares a typed password with the configured one in constant time. */
export function passwordMatches(
  password: string,
  attempt: string,
): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(password), digest(attempt));
}

/** Compares two texts in constant time, so how long it takes doesn't tell how much was right. */
export function safeEqual(
  first: string,
  second: string,
): boolean {
  const x = Buffer.from(first);
  const y = Buffer.from(second);

  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The page to return to after signing in: only paths on this site. It's read the way a browser reads it,
 * since "/\other.site" and "/<tab>/other.site" also lead to another site.
 */
export function safeNext(next: string | null): string {
  const here = "http://here.invalid";
  if (!next?.startsWith("/") || !URL.canParse(next, here)) {
    return "/";
  }

  const url = new URL(next, here);

  // A path can itself start with "//" once the browser has tidied it, as in "/.//other.site".
  return url.origin === here && !url.pathname.startsWith("//") ? url.pathname + url.search + url.hash : "/";
}
