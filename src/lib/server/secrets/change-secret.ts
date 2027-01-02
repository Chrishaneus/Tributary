import { NO_SCHEDULES } from "$app/env/private";
import { syncTriggersUsing } from "#lib/server/messages/message-triggers.ts";
import { forgetModelLists } from "#lib/server/providers/models.ts";
import { deleteSecret, saveSecret } from "#lib/server/security";

/** Saves a secret, or forgets it without a value, and lets what holds on to the old one know. */
export async function changeSecret(
  variable: string,
  value?: string,
): Promise<void> {
  await (value === undefined ? deleteSecret(variable) : saveSecret(variable, value));

  forgetModelLists();
  if (!NO_SCHEDULES) {
    await syncTriggersUsing(variable);
  }
}
