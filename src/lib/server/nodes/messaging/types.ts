import type { accountCall, StoredAccount } from "#lib/server/accounts";
import type { TeamsConfig, WhatsAppConfig } from "#lib/common/types";
import type { Attachment } from "#lib/server/nodes/types.ts";

/** A conversation as Graph lists it. */
export interface MessengerConversation {
  id: string;
  participants?: {
    data?: {
      id: string;
      name?: string;
    }[];
  };
  snippet?: string;
  updated_time?: string;
}

/** Calls Microsoft Graph with the account's token, and returns the reply's data. */
export type TeamsCall = (
  url: string,
  init: Parameters<typeof accountCall>[0]["init"],
  what: string,
) => Promise<Record<string, unknown>>;

export interface GraphMessage {
  id: string;
  createdDateTime?: string;
  webUrl?: string | null;
  messageType?: string;
  from?: {
    user?: { displayName?: string };
    application?: { displayName?: string };
  } | null;
  body?: {
    contentType?: string;
    content?: string;
  };
}

/** One Teams node's run as a connected account. */
export interface TeamsRun {
  config: TeamsConfig;
  filled: {
    text: string;
    channel: string;
    chat: string;
    message: string;
  };
  account: StoredAccount;
  call: TeamsCall;
  file?: Attachment;
}

/** A team or a channel, as Graph lists them. */
export interface TeamOrChannel {
  id: string;
  displayName: string;
}

export interface TelegramReply {
  ok: boolean;
  result?: unknown;
  description?: string;
  error_code?: number;
  parameters?: {
    retry_after?: number;
    migrate_to_chat_id?: number;
  };
}

export interface ViberReply {
  status: number;
  status_message: string;
  message_token: number | string;
  failed_list: unknown[];
}

export interface WhatsAppMediaKind {
  type: "image" | "video" | "audio" | "document";
  megabytes: number;
}

/** One WhatsApp node's run: its settings, filled in, and its way of calling WhatsApp. */
export interface WhatsAppRun {
  config: WhatsAppConfig;
  filled: {
    text: string;
    params: string;
    headerText: string;
    buttons: string;
  };
  file?: Attachment;
  call: (path: string, body: string | FormData) => Promise<Record<string, unknown>>;
}
