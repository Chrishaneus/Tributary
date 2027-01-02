import { runAndRecord } from "#lib/server/engine/run-and-record.ts";
import { createFromClient } from "#lib/server/generator/create-from-client.ts";
import { workflowFormat } from "#lib/server/generator/format.ts";
import {
  isTooLarge,
  TOO_LARGE,
  workflowOr400,
} from "#lib/server/http/request-body.ts";
import { handleMcpMessage } from "#lib/server/mcp/server.ts";
import { mcpToken } from "#lib/server/security";
import { getRun, listRuns } from "#lib/server/storage/runs.ts";
import { listWorkflows, saveWorkflow } from "#lib/server/storage/workflows.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";
import { timingSafeEqual } from "node:crypto";

function tokenMatches(header: string | null): boolean {
  const token = mcpToken();
  if (!token || !header) {
    return false;
  }

  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(token);

  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * MCP over streamable HTTP. Needs MCP_TOKEN as a bearer token. Browsers' cross-site requests are
 * refused (MCP asks servers to check Origin, against DNS rebinding).
 */
export const POST: RequestHandler = async ({
  request,
  url,
}) => {
  if (!mcpToken()) {
    return json(
      { message: "The MCP server is off. Make a token under Settings › Access for clients, or set MCP_TOKEN." },
      { status: 404 },
    );
  }

  const origin = request.headers.get("origin");
  if (origin !== null && origin !== url.origin) {
    return json({ message: "Cross-site requests are not allowed" }, { status: 403 });
  }

  if (!tokenMatches(request.headers.get("authorization"))) {
    return json(
      { message: "Send the MCP token as Authorization: Bearer <token>." },
      {
        status: 401,
        headers: { "WWW-Authenticate": "Bearer" },
      },
    );
  }

  let message: unknown;
  try {
    message = await request.json();
  } catch (failure) {
    const message = isTooLarge(failure) ? TOO_LARGE : "The body isn't valid JSON.";

    return json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message },
      },
      { status: isTooLarge(failure) ? 413 : 400 },
    );
  }

  const answer = await handleMcpMessage(
    message,
    {
      listWorkflows,
      run: async (
        workflow,
        input,
        signal,
      ) =>
        runAndRecord({
          workflow: workflowOr400(workflow),
          input,
          trigger: "mcp",
          signal,
        }),
      lastRun: async (workflowId) => {
        const newest = (await listRuns(workflowId)).find((run) => run.ok !== undefined);
        return newest ? getRun(workflowId, newest.id) : null;
      },
      // The client's model writes the workflow; the format leaves out this server's secret names.
      builder: {
        format: () =>
          `${workflowFormat()}\nPass the workflow object ({ name, description, nodes, edges }) to create_workflow.`,
        create: (raw) => createFromClient(raw, saveWorkflow),
      },
    },
    request.signal,
  );

  return answer ? json(answer) : new Response(null, { status: 202 });
};

/** No server-sent event stream: every answer comes in the POST's response. */
export const GET: RequestHandler = () =>
  new Response(null, {
    status: 405,
    headers: { Allow: "POST" },
  });
export const DELETE: RequestHandler = () =>
  new Response(null, {
    status: 405,
    headers: { Allow: "POST" },
  });
