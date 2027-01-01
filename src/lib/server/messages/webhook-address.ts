import type { WebhookServiceName } from "#lib/common/types";
import { ensureEnvLoaded } from "#lib/server/security";

/**
 * Where a service sends its messages: a whole address when the public one is set (WEBHOOK_ORIGIN, or
 * ORIGIN), otherwise only its path.
 */
export function webhookAddress(service: WebhookServiceName): string {
  ensureEnvLoaded();
  const path = `/api/hooks/messages/${service}`;
  const origin = process.env.WEBHOOK_ORIGIN?.trim() || process.env.ORIGIN?.trim();

  return origin && URL.canParse(origin) ? new URL(path, origin).href : path;
}
