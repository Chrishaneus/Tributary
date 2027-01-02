// What the generator sends the model: the request, and the open workflow in a short form.
import type { GenerateRequest, Workflow } from "#lib/common/types";
import { likelyKinds } from "#lib/server/generator/format.ts";
import { NODE_DEFAULTS } from "#lib/common/constants";

/** A copy of a workflow for the model: no ids it doesn't need, no positions, no webhook token. */
export function forModel(workflow: Workflow) {
  return {
    name: workflow.name,
    description: workflow.description,
    nodes: workflow.nodes.map((node) => {
      // Only the settings that differ from the defaults, as the format asks.
      const defaults = NODE_DEFAULTS[node.data.kind].config as unknown as Record<string, unknown>;
      const config = Object.fromEntries(
        Object.entries(node.data.config as unknown as Record<string, unknown>).filter(
          ([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key]),
        ),
      );

      return {
        id: node.id,
        data: {
          kind: node.data.kind,
          label: node.data.label,
          config,
          ...(node.data.errorBranch ? { errorBranch: true } : {}),
          ...(node.data.goOnAfterFailure ? { goOnAfterFailure: true } : {}),
        },
      };
    }),
    edges: workflow.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
    })),
  };
}

export function buildPrompt(request: GenerateRequest): string {
  const parts = [
    request.current
      ? "Change this workflow as the request below says. Keep the ids of the nodes you keep, and reply with the whole changed workflow."
      : "Make a workflow that does what the description below says.",
    "",
    "<description>",
    request.description.trim(),
    "</description>",
  ];

  if (request.current) {
    parts.push("", "<current-workflow>", JSON.stringify(forModel(request.current)), "</current-workflow>");
  }

  if (request.answers?.length) {
    parts.push("", "<answers>");
    for (const answered of request.answers) {
      parts.push(`Q: ${answered.question}`, `A: ${answered.answer}`);
    }

    parts.push("</answers>", "Use these answers; don't ask again.");
  }

  return parts.join("\n");
}

/** The node kinds to describe to the model: all of them, or the likely ones when the prompt has to be short. */
export const kindsFor = (request: GenerateRequest) =>
  request.compact
    ? likelyKinds(
        `${request.description} ${request.answers?.map((answer) => answer.answer).join(" ") ?? ""}`,
        request.current?.nodes.map((node) => node.data.kind),
      )
    : undefined;
