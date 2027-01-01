import type { MessageSource, MessageTrigger, MessageTriggerStatus } from "#lib/common/types";

/** A message a bot got. */
export interface IncomingMessage extends MessageSource {
  text: string;
  /** The chat's title, or the person's name. */
  chatName: string;
}

/** A workflow that runs for messages, while its trigger is on. */
export interface Subscription {
  workflowName: string;
  trigger: MessageTrigger;
  /** The bot's token, or why it can't be used. */
  token: string | undefined;
  problem: string | undefined;
  /** The runs under way, so they can be stopped. */
  running: Set<AbortController>;
  /** Names of the chats that wrote but aren't listed, by id, the latest last. */
  ignored: Map<string, string>;
}

export type ListenerStatus = Omit<MessageTriggerStatus, "ignored">;
