import type { TEST_MESSAGE_KINDS } from "#lib/common/constants";
import type { NodeConfigMap } from "#lib/common/types/nodes.ts";

/** The message that started a run: where it came from, for {{message.chat}} and the like. */
export interface MessageSource {
  /** The chat's id, to answer there. */
  chat: string;
  /** The message's own id, to reply to it. */
  id: string;
  /** The sender's name. */
  from: string;
}

export type TeamsChannel = {
  teamId: string;
  channelId: string;
};

export type TeamsMessage = {
  messageId: string;
  /** Known when the message was given as a link. */
  channel?: TeamsChannel;
};

/** Starts a saved workflow for each message a bot gets, with the message's text as the run input. */
export interface MessageTrigger {
  enabled: boolean;
  service: "telegram";
  /** The secret that holds the bot's token. */
  tokenSecret: string;
  /** Whose messages start runs: the listed chats', or anyone's who finds the bot. */
  from: "listed" | "anyone";
  /** The ids of the chats that may start runs, separated by commas, spaces or lines. */
  chats: string;
  /** Sends the run's result back to the chat. */
  reply: boolean;
}

/** How a workflow's message trigger is doing, for the side panel. */
export interface MessageTriggerStatus {
  state: "off" | "connecting" | "listening" | "failed";
  /** The bot's @name, once it has answered. */
  bot?: string;
  error?: string;
  /** Chats that wrote lately but aren't listed. */
  ignored: {
    chat: string;
    name: string;
  }[];
}

/** The node kinds that can send a test message. */
export type TestMessageKind = (typeof TEST_MESSAGE_KINDS)[number];

/** A test message's settings and where it goes, or why it can't be sent. */
export type TestMessagePlan<K extends TestMessageKind> =
  | {
      config: NodeConfigMap[K];
      target: string;
    }
  | { problem: string };
