import { json } from "@sveltejs/kit";
import { messageTriggerStatus } from "#lib/server/messages/message-triggers.ts";
import type { RequestHandler } from "./$types";

/** How the saved workflow's message trigger is doing: whether the bot answers, and which chats it ignored. */
export const GET: RequestHandler = ({ params }) => json(messageTriggerStatus(params.id));
