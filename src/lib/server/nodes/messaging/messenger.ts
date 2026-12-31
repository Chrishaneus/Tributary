// Messenger, through Meta's Send API with a Page's own token. Sending needs the pages_messaging
// permission, which the account gets when connected with "Connect with Messenger". Meta's Messenger
// reference pages couldn't be read in December 2026; the requests follow the long-standing Send API.
import type { TextResult } from "#lib/server/engine/types.ts";
import { AccountCallError, accountCall } from "#lib/server/accounts/connect.ts";
import { GRAPH, metaPage } from "#lib/server/nodes/social/meta.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";
import { MESSENGER_TEXT_LIMIT } from "#lib/common/constants/messaging.ts";
import type { MessengerConfig } from "#lib/common/types.ts";

/** Says what a Send API refusal means, by Graph error code and subcode. */
function explain(failure: unknown): never {
  if (!(failure instanceof AccountCallError)) {
    throw failure;
  }

  const error = (failure.data.error ?? {}) as {
    code?: number;
    error_subcode?: number;
  };

  let hint = "";
  if (error.code === 10 && error.error_subcode === 2018278) {
    hint =
      " More than 24 hours have passed since this person last wrote. Choose a message tag that fits the message, such as Human agent (up to 7 days, for a person's own reply).";
  } else if (error.code === 100 && error.error_subcode === 2018001) {
    hint = " No one with that id has written to this Page; take the id from the Page's conversations.";
  } else if (error.code === 551) {
    hint = " This person isn't available to message right now.";
  } else if (
    error.code === 200 ||
    error.code === 230 ||
    error.code === 10
  ) {
    hint = ' The account may lack Messenger permission: reconnect it with "Connect with Messenger" under Settings.';
  }

  throw new AccountCallError(`${failure.message}${hint}`, failure.status, failure.data);
}

type Page = Awaited<ReturnType<typeof metaPage>>;

/** A conversation as Graph lists it. */
interface Conversation {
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

async function listConversations({
  page,
  config,
  signal,
  policy,
}: {
  page: Page;
  config: MessengerConfig;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const params = new URLSearchParams({
    platform: "messenger",
    fields: "participants,updated_time,snippet",
    limit: String(config.limit),
  });
  const { data } = await accountCall({
    token: page.accessToken,
    url: `${GRAPH}/${page.id}/conversations?${params}`,
    init: {},
    policy,
    signal,
    what: "Reading the Page's conversations",
  }).catch(explain);

  const conversations = ((data.data as Conversation[]) ?? []).map((conversation) => ({
    id: conversation.id,
    // The people in it other than the Page: their ids are what sending needs.
    people: (conversation.participants?.data ?? [])
      .filter((person) => person.id !== page.id)
      .map(({ id, name }) => ({ id, name })),
    snippet: conversation.snippet,
    updatedAt: conversation.updated_time,
  }));

  return {
    text: JSON.stringify(conversations, null, 2),
    meta: { page: page.name, conversations: conversations.length },
  };
}

async function sendMessage({
  page,
  config,
  filled,
  signal,
  policy,
}: {
  page: Page;
  config: MessengerConfig;
  filled: {
    recipient: string;
    text: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const recipient = filled.recipient.trim();
  if (!/^\d+$/.test(recipient)) {
    throw new Error("Give the person's id for this Page (a number; list the Page's conversations to find it).");
  }

  const text = filled.text.trim();
  if (!text) {
    throw new Error("The message is empty.");
  }

  if ([...text].length > MESSENGER_TEXT_LIMIT) {
    throw new Error(
      `Messenger messages can be at most ${MESSENGER_TEXT_LIMIT} characters; this one has ${[...text].length}.`,
    );
  }

  const { data } = await accountCall({
    token: page.accessToken,
    url: `${GRAPH}/${page.id}/messages`,
    init: {
      method: "POST",
      json: {
        recipient: { id: recipient },
        messaging_type: config.tag === "none" ? "RESPONSE" : "MESSAGE_TAG",
        ...(config.tag === "none" ? {} : { tag: config.tag }),
        message: { text },
      },
    },
    policy,
    signal,
    what: "Sending the message",
  }).catch(explain);

  return {
    text: JSON.stringify(
      {
        messageId: data.message_id,
        recipient: data.recipient_id,
      },
      null,
      2,
    ),
    meta: { page: page.name, messageId: data.message_id },
  };
}

/** Sends a message from a Facebook Page to someone who wrote to it, or lists the Page's conversations. */
export async function runMessenger({
  config,
  filled,
  signal,
  policy,
}: {
  config: MessengerConfig;
  filled: {
    recipient: string;
    text: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const page = await metaPage(config.account, config.page);
  return config.action === "conversations"
    ? listConversations({
        page,
        config,
        signal,
        policy,
      })
    : sendMessage({
        page,
        config,
        filled,
        signal,
        policy,
      });
}
