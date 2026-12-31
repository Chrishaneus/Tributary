import { json } from "@sveltejs/kit";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { explainWorkflow } from "#lib/server/generator/generate.ts";
import { readJson, workflowOr400 } from "#lib/server/request-body.ts";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";
import { streamed, wantsStream } from "#lib/server/generator/stream.ts";
import type { RequestHandler } from "./$types";

/** A plain-language summary of a workflow: { workflow, provider?, model? } → { text }. */
export const POST: RequestHandler = async ({ request }) => {
  const body = await readJson<{
    workflow?: unknown;
    provider?: unknown;
    model?: unknown;
  }>(request);
  const workflow = workflowOr400(body.workflow);
  const options = {
    provider: typeof body.provider === "string" ? body.provider : "",
    model: typeof body.model === "string" ? body.model : "",
  };
  if (wantsStream(request)) {
    return streamed(request, (signal, emit) =>
      explainWorkflow({
        workflow,
        options,
        signal,
        onText: (text) =>
          emit({
            type: "text",
            text,
          }),
      }),
    );
  }

  try {
    const { text, meta } = await explainWorkflow({
      workflow,
      options,
      signal: request.signal,
    });
    return json({
      text,
      meta,
    });
  } catch (error) {
    return json({ message: hideSecrets(describeClaudeError(error)) }, { status: 502 });
  }
};
