import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";

/**
 * Posts a message to a Slack incoming webhook. The webhook URL is a secret, so it's read from
 * SECRET_<name> and never appears in errors, run logs or history.
 */
export async function postToSlack(
  text: string,
  webhookSecret: string,
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<void> {
  if (!text.trim()) throw new Error("The message is empty.");
  const url = fillSecrets(`{{secret.${webhookSecret.trim()}}}`);
  if (!/^https:\/\//i.test(url)) throw new Error(`SECRET_${webhookSecret} must be an https:// webhook URL.`);

  const res = await guardedFetch(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal },
    policy,
  );
  if (!res.ok) {
    const reply = (await res.text()).slice(0, 200);
    const hint = res.status === 404 || res.status === 403 ? " Check that the webhook URL is still active." : "";
    throw new Error(`Slack answered ${res.status}.${hint} ${reply}`.trim());
  }
}
