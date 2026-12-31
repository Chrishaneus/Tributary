import { createHash, createHmac, timingSafeEqual } from "node:crypto";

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

function safeEqual(
  first: string,
  second: string,
): boolean {
  const x = Buffer.from(first);
  const y = Buffer.from(second);

  return x.length === y.length && timingSafeEqual(x, y);
}

/** Only same-site paths are allowed as the page to return to after signing in. */
export const safeNext = (next: string | null) => (next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
