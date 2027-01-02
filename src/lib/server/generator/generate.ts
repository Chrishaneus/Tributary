// The workflow generator: a model reads a description (and, to change a workflow, the workflow) and
// replies with a workflow in the import format, or with questions. The reply is checked like an import
// and against the workflow checks; problems go back to the model to fix, a couple of times. Nothing is
// saved or run: the editor opens the result for the person to review.
import { totalEstimate } from "#lib/common/models/pricing.ts";
import type {
  GenerateRequest,
  GenerateEvent,
  GenerateResult,
  Workflow,
} from "#lib/common/types";
import { ask } from "#lib/server/generator/ask.ts";
import { REPLY_FORMAT, workflowFormat } from "#lib/server/generator/format.ts";
import { layOut } from "#lib/server/generator/layout.ts";
import { buildPrompt, kindsFor } from "#lib/server/generator/prompt.ts";
import {
  checkGenerated,
  extractJson,
  isObject,
} from "#lib/server/generator/reply.ts";
import {
  reviewNotes,
  secretNames,
  secretsUsed,
} from "#lib/server/generator/review.ts";
import type { Attempt } from "#lib/server/generator/types.ts";

/** How many times problems are sent back to the model before the result is shown as it is. */
export const MAX_FIXES = 2;

const addUsage = (
  first: Record<string, unknown>,
  second: Record<string, unknown>,
) => ({
  ...second,
  inputTokens: Number(first.inputTokens ?? 0) + Number(second.inputTokens ?? 0),
  outputTokens: Number(first.outputTokens ?? 0) + Number(second.outputTokens ?? 0),
  ...totalEstimate([first, second]),
});

const statusOf = (
  attempt: number,
  problems: number,
) =>
  attempt === 1
    ? "Asking the model…"
    : `Asking the model to fix ${problems} problem${problems === 1 ? "" : "s"} (round ${attempt - 1} of ${MAX_FIXES})…`;

/** A workflow the model made, without what it may not set, and with what the person should look at. */
function generated(
  {
    workflow,
    problems,
    reply,
  }: Attempt & { workflow: Workflow },
  request: GenerateRequest,
) {
  const { schedule: _s, messages: _t, mcp: _m, webhook: _w, id: _id, ...rest } = workflow;
  const nodes = layOut(workflow, request.current);
  const known = new Set(secretNames());

  return {
    kind: "workflow" as const,
    workflow: { ...rest, nodes },
    summary: typeof reply?.summary === "string" ? reply.summary : "",
    review: reviewNotes(workflow, reply?.review),
    problems,
    missingSecrets: secretsUsed(workflow).filter((name) => !known.has(name)),
  };
}

/** Generates a workflow, or a change to one, from a description. */
export async function generateWorkflow(
  request: GenerateRequest,
  signal: AbortSignal,
  onEvent: (event: GenerateEvent) => void = () => {},
): Promise<GenerateResult> {
  if (!request.description.trim()) {
    throw new Error("Describe what the workflow should do.");
  }

  const system = `${workflowFormat(secretNames(), { only: kindsFor(request) })}\n${REPLY_FORMAT}`;
  const firstPrompt = buildPrompt(request);
  let prompt = firstPrompt;
  let meta: Record<string, unknown> = {};
  let last: Attempt = { problems: [] };
  let attempts = 0;

  for (let attempt = 1; attempt <= MAX_FIXES + 1; attempt++) {
    attempts = attempt;
    onEvent({
      type: "status",
      text: statusOf(attempt, last.problems.length),
    });

    const answer = await ask({
      request,
      prompt,
      system,
      signal,
      onText: (text) =>
        onEvent({
          type: "text",
          text,
        }),
    });

    meta = addUsage(meta, answer.meta);

    let reply: unknown;
    try {
      reply = extractJson(answer.text);
    } catch (error) {
      last = { problems: [(error as Error).message] };
      prompt = `${firstPrompt}\n\nYour previous reply had no JSON object. Reply with one JSON object only, as the format says.`;
      continue;
    }

    if (
      isObject(reply) &&
      Array.isArray(reply.questions) &&
      reply.questions.length &&
      !reply.workflow
    ) {
      return { kind: "questions", questions: reply.questions.map(String).slice(0, 5), meta };
    }

    const raw = isObject(reply) && isObject(reply.workflow) ? reply.workflow : reply;

    last = { ...checkGenerated(raw), reply: isObject(reply) ? reply : undefined };
    if (!last.problems.length) {
      break;
    }

    if (attempt <= MAX_FIXES) {
      prompt = `${firstPrompt}\n\nYour previous reply:\n${JSON.stringify(raw)}\n\nIt has these problems:\n${last.problems
        .map((problem) => `- ${problem}`)
        .join("\n")}\n\nReply with the corrected JSON object, in the same form.`;
    }
  }

  if (!last.workflow) {
    throw new Error(`The model didn't return a workflow this app can open: ${last.problems.join(" ")}`);
  }

  return {
    ...generated(
      {
        ...last,
        workflow: last.workflow,
      },
      request,
    ),
    attempts,
    meta,
  };
}
