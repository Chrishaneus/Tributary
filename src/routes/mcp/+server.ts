import { json } from "@sveltejs/kit";
import { timingSafeEqual } from "node:crypto";
import { MCP_TOKEN } from "$app/env/private";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import { handleMcpMessage } from "#lib/server/mcp/server.ts";
import { workflowOr400 } from "#lib/server/request-body.ts";
import { createRunRecorder, getRun, listRuns } from "#lib/server/storage/runs.ts";
import { listWorkflows, saveWorkflow } from "#lib/server/storage/workflows.ts";
import { workflowFormat } from "#lib/server/generator/format.ts";
import { createFromClient } from "#lib/server/generator/generate.ts";
import type { RequestHandler } from "./$types";

function tokenMatches(header: string | null): boolean {
  if (!MCP_TOKEN || !header) return false;
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(MCP_TOKEN);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * MCP over streamable HTTP. Needs MCP_TOKEN as a bearer token. Browsers' cross-site requests are
 * refused (MCP asks servers to check Origin, against DNS rebinding).
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!MCP_TOKEN) return json({ message: "The MCP server is off. Set MCP_TOKEN to turn it on." }, { status: 404 });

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
  } catch {
    return json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "The body isn't valid JSON." } },
      { status: 400 },
    );
  }

  const answer = await handleMcpMessage(
    message,
    {
      listWorkflows,
      run: async (workflow, input, signal) => {
        const parsed = workflowOr400(workflow);
        const recorder = createRunRecorder(parsed, input, "mcp");
        const summary = await runToCompletion({ workflow: parsed, input, signal, observe: recorder.observe });
        await recorder.save().catch((err) => console.error("Couldn't save the run to history:", err));
        return summary;
      },
      lastRun: async (workflowId) => {
        const [newest] = await listRuns(workflowId);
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
export const GET: RequestHandler = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const DELETE: RequestHandler = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
