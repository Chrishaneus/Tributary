import type { TriggerState } from "#lib/server/messages/types.ts";

/** Kept on globalThis so a dev-server reload doesn't start a second listener for a bot. */
export const { subscriptions, listeners, delivered } = ((
  globalThis as { __messageTriggers?: TriggerState }
).__messageTriggers ??= {
  subscriptions: new Map(),
  listeners: new Map(),
  delivered: new Map(),
});
