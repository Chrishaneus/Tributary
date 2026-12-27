import { json } from "@sveltejs/kit";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { explainWorkflow } from "#lib/server/generator/generate.ts";
import { readJson, workflowOr400 } from "#lib/server/request-body.ts";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";
import type { RequestHandler } from "./$types";

/** A plain-language summary of a workflow: { workflow, provider?, model? } → { text }. */
export const POST: RequestHandler = async ({ request }) => {
  const body = await readJson<{ workflow?: unknown; provider?: unknown; model?: unknown }>(request);
  const workflow = workflowOr400(body.workflow);
  try {
    const { text, meta } = await explainWorkflow(
      workflow,
      {
        provider: typeof body.provider === "string" ? body.provider : "",
        model: typeof body.model === "string" ? body.model : "",
      },
      request.signal,
    );
    return json({ text, meta });
  } catch (err) {
    return json({ message: hideSecrets(describeClaudeError(err)) }, { status: 502 });
  }
};
