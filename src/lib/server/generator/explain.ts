// Explaining an existing workflow in plain language.
import type { Workflow } from "#lib/common/types";
import type { TextResult } from "#lib/server/engine/types.ts";
import { ask } from "#lib/server/generator/ask.ts";
import { NODE_GUIDE } from "#lib/server/generator/format.ts";
import { forModel } from "#lib/server/generator/prompt.ts";
import { MOCK_CLAUDE } from "$app/env/private";

/** A plain-language summary of what a workflow does, from the model. */
export async function explainWorkflow({
  workflow,
  options,
  signal,
  onText = () => {},
}: {
  workflow: Workflow;
  options: {
    provider?: string;
    model?: string;
  };
  signal: AbortSignal;
  onText?: (delta: string) => void;
}): Promise<TextResult> {
  const kinds = [...new Set(workflow.nodes.map((node) => node.data.kind))];

  if (MOCK_CLAUDE) {
    const steps = workflow.nodes.filter((node) => node.data.kind !== "trigger").map((node) => node.data.label);
    const text = `Mock: this workflow runs ${steps.join(", then ") || "nothing yet"}.`;

    onText(text);
    return { text, meta: { mock: true } };
  }

  const system = [
    "You explain automation workflows to the person who uses them, in plain language: two to four sentences on what the workflow does, what it starts from and what it produces, and anything it sends or changes. No lists, no headings, no node ids.",
    "",
    "The node kinds it uses:",
    ...kinds.map((kind) => `- ${kind}: ${NODE_GUIDE[kind]}`),
  ].join("\n");

  const prompt = `<workflow>\n${JSON.stringify(forModel(workflow))}\n</workflow>`;
  const answer = await ask({
    request: { description: "explain", ...options },
    prompt,
    system,
    signal,
    onText,
  });

  return { text: answer.text.trim(), meta: answer.meta };
}
