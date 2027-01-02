import {
  MESSAGE_CHAT_IDS,
  MESSAGE_SERVICES,
  MESSAGE_TOKEN_SECRETS,
  SECRET_NAME,
} from "#lib/common/constants";
import type { MessageService, MessageTrigger } from "#lib/common/types";

export const isMessageService = (value: unknown): value is MessageService =>
  MESSAGE_SERVICES.some((service) => service === value);

export const newMessageTrigger = (service: MessageService = "telegram"): MessageTrigger => ({
  enabled: false,
  service,
  tokenSecret: MESSAGE_TOKEN_SECRETS[service],
  phoneNumberId: "",
  // The secret that connecting Facebook accounts uses, since it's often the same app.
  appSecret: "META_CLIENT_SECRET",
  account: "",
  page: "",
  from: "listed",
  chats: "",
  reply: true,
});

/** The chat ids in a message trigger's list. */
export const listedChats = (chats: string): string[] => chats.split(/[\s,;]+/).filter(Boolean);

/** What's missing for getting the service's messages, or undefined. */
function serviceProblem({
  service,
  tokenSecret,
  phoneNumberId,
  appSecret,
  account,
  page,
}: MessageTrigger): string | undefined {
  if (service === "messenger") {
    return account && page ? undefined : "Choose the Facebook account and the Page that gets the messages.";
  }

  if (!SECRET_NAME.test(tokenSecret.trim())) {
    const what = service === "whatsapp" ? "WhatsApp's access token" : "the bot's token";
    return `Enter the name of the secret that holds ${what} (letters, digits and _).`;
  }

  if (service !== "whatsapp") {
    return undefined;
  }

  if (!/^\d+$/.test(phoneNumberId.trim())) {
    return "Enter the phone number id (a number, from the app's WhatsApp settings).";
  }

  return SECRET_NAME.test(appSecret.trim())
    ? undefined
    : "Enter the name of the secret that holds the Meta app's secret (letters, digits and _).";
}

/** What keeps a message trigger from working, or undefined. */
export function messageTriggerProblem(trigger: MessageTrigger): string | undefined {
  const problem = serviceProblem(trigger);
  if (problem || trigger.from === "anyone") {
    return problem;
  }

  // No chats yet is fine: the side panel shows who writes to the bot, to allow them.
  const { pattern, hint } = MESSAGE_CHAT_IDS[trigger.service];
  const wrong = listedChats(trigger.chats).find((chat) => !pattern.test(chat));

  return wrong ? `"${wrong}" isn't a chat's id, ${hint}.` : undefined;
}
