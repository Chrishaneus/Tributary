import { json } from "@sveltejs/kit";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { generateWorkflow } from "#lib/server/generator/generate.ts";
import { readJson, workflowOr400 } from "#lib/server/request-body.ts";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";
import { streamed, wantsStream } from "#lib/server/generator/stream.ts";
import type { RequestHandler } from "./$types";

interface Body {
  description?: unknown;
  provider?: unknown;
  model?: unknown;
  current?: unknown;
  answers?: unknown;
  compact?: unknown;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * Generates a workflow from a description, or a change to `current`: { description, provider?, model?,
 * current?, answers? }. Answers with the workflow to review, or with the model's questions. Nothing is
 * saved. Closing the request stops the model.
 */
export const POST: RequestHandler = async ({ request }) => {
  const body = await readJson<Body>(request);
  const description = text(body.description);
  if (!description.trim()) {
    return json({ message: "Describe what the workflow should do." }, { status: 400 });
  }

  if (description.length > 20_000) {
    return json({ message: "The description is too long." }, { status: 400 });
  }

  const answers = Array.isArray(body.answers)
    ? body.answers
        .filter(
          (
            entry,
          ): entry is {
            question: unknown;
            answer: unknown;
          } => typeof entry === "object" && entry !== null,
        )
        .map((answer) => ({ question: text(answer.question), answer: text(answer.answer) }))
        .filter((answer) => answer.question && answer.answer.trim())
    : [];

  const generateRequest = {
    description,
    provider: text(body.provider),
    model: text(body.model),
    ...(body.current ? { current: workflowOr400(body.current) } : {}),
    answers,
    compact: body.compact === true,
  };

  // Streamed for the editor, which shows progress; a plain answer otherwise.
  if (wantsStream(request)) {
    return streamed(request, (signal, emit) => generateWorkflow(generateRequest, signal, emit));
  }

  try {
    return json(await generateWorkflow(generateRequest, request.signal));
  } catch (error) {
    return json({ message: hideSecrets(describeClaudeError(error)) }, { status: 502 });
  }
};
