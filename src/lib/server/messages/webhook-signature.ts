import type { Delivery } from "#lib/server/messages/types.ts";
import { safeEqual } from "#lib/server/security";
import { createHmac } from "node:crypto";

/** Whether whoever sent this knows the key: both Meta and Viber sign with HMAC-SHA256, and Meta puts "sha256=" before it. */
export function isSigned(
  {
    body,
    signature,
  }: Delivery,
  key: string,
): boolean {
  const given = signature?.replace(/^sha256=/, "").toLowerCase();

  return Boolean(given && key) && safeEqual(given!, createHmac("sha256", key).update(body).digest("hex"));
}

/** What to enter as the "verify token" in a Meta app: made from the app's secret, so it needs no setting of its own. */
export const metaVerifyToken = (appSecret: string): string =>
  createHmac("sha256", appSecret).update("tributary-webhook").digest("base64url").slice(0, 32);
