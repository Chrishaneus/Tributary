import type { MESSAGE_SERVICES, TEST_MESSAGE_KINDS } from "#lib/common/constants";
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

/** A service whose messages can start a workflow. */
export type MessageService = (typeof MESSAGE_SERVICES)[number];

/** What a service's ids of chats look like. */
export interface ChatIdFormat {
  pattern: RegExp;
  /** Ends the sentence that says an id is wrong. */
  hint: string;
}

/** The services that send messages to a public address; Telegram is asked for them instead. */
export type WebhookServiceName = Exclude<MessageService, "telegram">;

/** Starts a saved workflow for each message a bot gets, with the message's text as the run input. */
export interface MessageTrigger {
  enabled: boolean;
  service: MessageService;
  /** The secret that holds the bot's token, or WhatsApp's access token. */
  tokenSecret: string;
  /** WhatsApp: the number that gets the messages. */
  phoneNumberId: string;
  /** WhatsApp: the secret that holds the Meta app's own secret, which signs the messages. */
  appSecret: string;
  /** Messenger: the connected Meta account, and its Page that gets the messages. */
  account: string;
  page: string;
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
  /** The saved trigger's service, unless it's off. */
  service?: MessageService;
  /** The name of the bot, number or Page, once the service has answered. */
  bot?: string;
  error?: string;
  /** For the services that send messages here. */
  webhook?: {
    /** Where they send them: a whole address, or only its path when the public address isn't set. */
    address: string;
    /** What Meta asks for next to the address. */
    verifyToken?: string;
    /** Whether anything has arrived since the trigger was saved or the server started. */
    received: boolean;
  };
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

/** The parts of a link Teams copies ("Copy link"), such as /l/channel/<id>/<name>?groupId=<team>. */
export type TeamsLink = {
  kind: string;
  id: string;
  rest: string[];
  params: URLSearchParams;
};

/** What a node would send as its test message, before checking that it can. */
export interface TestMessageDraft<K extends TestMessageKind> {
  /** The node's settings with a fixed text, since its own may use placeholders only a run fills in. */
  config: NodeConfigMap[K];
  /** Where it goes, for the question and the result. */
  target: string;
  /** The settings that say where it goes, which placeholders would leave open. */
  places?: string[];
  /** The name of the secret it needs, and what that holds. */
  secret?: [name: string, holds: string];
  /** The node is set to read or list instead of send. */
  reads?: boolean;
}
