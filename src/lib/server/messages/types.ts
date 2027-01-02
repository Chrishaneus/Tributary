import type {
  MessageSource,
  MessageTrigger,
  MessageTriggerStatus,
} from "#lib/common/types";
import type { TelegramListener } from "#lib/server/messages/telegram-listener.ts";
import type { WebhookConnection } from "#lib/server/messages/webhook-connection.ts";

/** A message a bot got. */
export interface IncomingMessage extends MessageSource {
  text: string;
  /** The chat's title, or the person's name. */
  chatName: string;
}

/** A message in what a service sent to the webhook. */
export interface DeliveredMessage {
  message: IncomingMessage;
  /** The number or Page it was written to, for the services that send several ones' messages to one address. */
  inbox?: string;
  /** When it was written, in milliseconds since 1970. */
  sentAt: number;
}

/** What a service sent to the webhook, as it arrived. */
export interface Delivery {
  body: Uint8Array;
  signature: string | null;
}

/** An answer to send to a chat, short enough for one message. */
export interface Answer {
  trigger: MessageTrigger;
  chat: string;
  text: string;
  /** The name of the bot, number or Page, once known. */
  bot: string | undefined;
  signal: AbortSignal;
}

/** A service that sends its messages to a public address of this app. */
export interface WebhookService {
  /** The header with the signature of what it sends. */
  signatureHeader: string;
  textLimit: number;
  /** The key it signs with. Throws saying what to fix when it isn't set. */
  signingKey: (trigger: MessageTrigger) => string;
  /** What it asks the address for before using it, when it does. */
  verifyToken?: (trigger: MessageTrigger) => string;
  /** The number or Page whose messages the trigger is for. */
  inbox?: (trigger: MessageTrigger) => string;
  /** The messages in something it sent; anything else it tells of is left out. */
  read: (body: string) => DeliveredMessage[];
  /** Checks the settings, and asks for the messages where the service lets an app do that. Returns whom it connected as. */
  connect: (trigger: MessageTrigger, signal: AbortSignal) => Promise<string>;
  /** The sender's name, for a service that only sends their id. */
  senderName?: (trigger: MessageTrigger, chat: string) => Promise<string>;
  send: (answer: Answer) => Promise<unknown>;
}

/** A workflow that runs for messages, while its trigger is on. */
export interface Subscription {
  workflowName: string;
  trigger: MessageTrigger;
  /** Telegram: the bot's token. */
  token?: string;
  /** The other services: the connection to them. */
  connection?: WebhookConnection;
  /** Why the trigger can't be used. */
  problem: string | undefined;
  /** The runs under way, so they can be stopped. */
  running: Set<AbortController>;
  /** Names of the chats that wrote but aren't listed, by id, the latest last. */
  ignored: Map<string, string>;
}

export type ListenerStatus = Omit<MessageTriggerStatus, "ignored" | "webhook" | "service">;

/** The parts of a Bot API Update that are read. */
export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: Record<string, unknown>;
    from?: Record<string, unknown>;
    text?: string;
    caption?: string;
  };
}

/** The message triggers that are on, and what they have got. */
export interface TriggerState {
  /** By workflow id. */
  subscriptions: Map<string, Subscription>;
  /** By bot token. */
  listeners: Map<string, TelegramListener>;
  /** When each message from a webhook was written, by workflow and message id, to run only once for it. */
  delivered: Map<string, number>;
}
