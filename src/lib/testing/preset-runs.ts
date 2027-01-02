// Runs presets against a stand-in for GitHub or another Git server, answering their approvals.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  Preset,
  RunEvent,
  Workflow,
} from "#lib/common/types";
import { decide } from "#lib/server/engine/approvals.ts";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import type { GithubStandIn, PresetRun } from "#lib/testing/types.ts";

/** A server that answers from `replies`, by method and path, and keeps what was posted to it. */
export async function startGithub(replies: Record<string, unknown>): Promise<GithubStandIn> {
  const posted: GithubStandIn["posted"] = [];
  const server = createServer(async (request, response) => {
    const path = request.url!.split("?")[0];
    const body = (await request.toArray()).join("");
    if (body) {
      // Phabricator's calls are forms, with the parameters as JSON.
      const json = body.startsWith("{") ? body : (new URLSearchParams(body).get("params") ?? "{}");

      posted.push({
        path,
        body: JSON.parse(json) as Record<string, unknown>,
      });
    }

    const reply = replies[`${request.method} ${path}`];

    if (typeof reply === "string") {
      response.end(reply);
      return;
    }

    response.writeHead(reply ? 200 : 404).end(JSON.stringify(reply ?? {}));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    posted,
    close: () => server.close(),
  };
}

/** Runs a preset to the end. `approve` answers each approval, from its message. */
export async function runPreset({
  preset,
  input,
  githubUrl,
  gitServers = `github.com github ${githubUrl}`,
  approve = () => true,
}: {
  preset: Preset;
  input: string;
  githubUrl: string;
  /** GIT_SERVERS for the run, when it isn't about github.com. */
  gitServers?: string;
  approve?: (message: string) => boolean;
}): Promise<PresetRun> {
  const { category: _category, ...workflow } = structuredClone(preset);
  for (const { data } of workflow.nodes) {
    if (data.kind === "http") {
      data.config.url = data.config.url.replace("https://api.github.com", githubUrl);
    }
  }

  process.env.GIT_SERVERS = gitServers;

  const outputs: Record<string, string> = {};
  const asked: string[] = [];
  let end: Extract<RunEvent, { type: "run-end" }> | undefined;

  await runWorkflow({
    workflow: workflow as Workflow,
    triggerInput: input,
    signal: new AbortController().signal,
    report: (event) => {
      if (event.type === "node-end") {
        outputs[event.nodeId] = event.output;
      } else if (event.type === "node-waiting") {
        asked.push(event.message);
        setImmediate(() => decide(event.approvalId, approve(event.message)));
      } else if (event.type === "run-end") {
        end = event;
      }
    },
  });

  return { outputs, asked, error: end?.error };
}
