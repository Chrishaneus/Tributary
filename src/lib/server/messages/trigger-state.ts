import type { Subscription } from "#lib/server/messages/types.ts";
import type { TelegramListener } from "#lib/server/messages/telegram-listener.ts";

interface Triggers {
  /** By workflow id. */
  subscriptions: Map<string, Subscription>;
  /** By bot token. */
  listeners: Map<string, TelegramListener>;
  /** When each message from a webhook was written, by workflow and message id, to run only once for it. */
  delivered: Map<string, number>;
}

/** Kept on globalThis so a dev-server reload doesn't start a second listener for a bot. */
export const { subscriptions, listeners, delivered } = ((
  globalThis as { __messageTriggers?: Triggers }
).__messageTriggers ??= {
  subscriptions: new Map(),
  listeners: new Map(),
  delivered: new Map(),
});
