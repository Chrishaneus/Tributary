import { REPLY_FORMAT, workflowFormat } from "#lib/server/generator/format.ts";
import type { RequestHandler } from "./$types";

/**
 * Instructions for writing a workflow this app imports, for pasting into any LLM chat. Without the
 * names of this server's secrets, since the text leaves the app.
 */
export const GET: RequestHandler = () =>
  new Response(
    `${workflowFormat()}\n${REPLY_FORMAT}\n\nThe person will import your reply into Tributary (Workflow › Import…).\n`,
    { headers: { "content-type": "text/markdown; charset=utf-8" } },
  );
