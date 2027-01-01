import { SECRET_NAME } from "#lib/common/constants";
import type { MessageTrigger } from "#lib/common/types";

export const newMessageTrigger = (): MessageTrigger => ({
  enabled: false,
  service: "telegram",
  tokenSecret: "TELEGRAM_BOT_TOKEN",
  from: "listed",
  chats: "",
  reply: true,
});

/** The chat ids in a message trigger's list. */
export const listedChats = (chats: string): string[] => chats.split(/[\s,;]+/).filter(Boolean);

/** What keeps a message trigger from working, or undefined. */
export function messageTriggerProblem({
  tokenSecret,
  from,
  chats,
}: MessageTrigger): string | undefined {
  if (!SECRET_NAME.test(tokenSecret.trim())) {
    return "Enter the name of the secret that holds the bot's token (letters, digits and _).";
  }

  if (from === "anyone") {
    return undefined;
  }

  // No chats yet is fine: the side panel shows who writes to the bot, to allow them.
  const wrong = listedChats(chats).find((chat) => !/^-?\d+$/.test(chat));

  return wrong ? `"${wrong}" isn't a chat's id, which is a number such as 123456789 or -1001234567890.` : undefined;
}
