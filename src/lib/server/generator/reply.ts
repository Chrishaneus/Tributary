// Reading the model's reply: finding its JSON, forgiving small slips, and listing what's wrong with the workflow.
import type { Workflow } from "#lib/common/types";
import { validateWorkflow } from "#lib/common/validation/validate-workflow.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";

/**
 * The first JSON object in a reply: the whole reply, a fenced block, or an object inside prose. Throws
 * when there's none.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Look for an object inside.
  }

  for (let start = trimmed.indexOf("{"); start !== -1; start = trimmed.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < trimmed.length; i++) {
      const character = trimmed[i];
      if (inString) {
        if (character === "\\") {
          i++;
        } else if (character === '"') {
          inString = false;
        }
      } else if (character === '"') {
        inString = true;
      } else if (character === "{") {
        depth++;
      } else if (character === "}" && --depth === 0) {
        try {
          return JSON.parse(trimmed.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }

  throw new SchemaError("The reply has no JSON object in it.");
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Turns the model's workflow into the import format, forgiving small slips: nodes with kind and config
 * at the top level, missing positions, edges without ids or with from/to.
 */
function normalize(raw: Record<string, unknown>): Record<string, unknown> {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const edges = Array.isArray(raw.edges) ? raw.edges : [];

  return {
    name: raw.name,
    description: raw.description ?? "",
    nodes: nodes.map((node) => {
      if (!isObject(node)) {
        return node;
      }

      const data = isObject(node.data)
        ? node.data
        : {
            kind: node.kind,
            label: node.label,
            config: node.config,
            errorBranch: node.errorBranch,
            goOnAfterFailure: node.goOnAfterFailure,
          };

      return { id: node.id, position: { x: 0, y: 0 }, data };
    }),
    edges: edges.map((edge, i) => {
      if (!isObject(edge)) {
        return edge;
      }

      return {
        id: typeof edge.id === "string" && edge.id ? edge.id : `e${i + 1}`,
        source: edge.source ?? edge.from,
        target: edge.target ?? edge.to,
        sourceHandle: edge.sourceHandle ?? edge.branch ?? null,
      };
    }),
  };
}

/** Problems that make the workflow unusable: the import checks first, then the workflow checks' errors. */
export function checkGenerated(raw: unknown): {
  workflow?: Workflow;
  problems: string[];
} {
  if (!isObject(raw)) {
    return { problems: ["The workflow must be a JSON object."] };
  }

  let workflow: Workflow;
  try {
    workflow = parseWorkflow(normalize(raw));
  } catch (error) {
    if (error instanceof SchemaError) {
      return { problems: [error.message] };
    }

    throw error;
  }

  const label = (id?: string) => workflow.nodes.find((node) => node.id === id)?.data.label ?? id;
  const problems = validateWorkflow(workflow)
    .filter((issue) => issue.severity === "error")
    .map((issue) => (issue.nodeId ? `${label(issue.nodeId)} (${issue.nodeId}): ${issue.message}` : issue.message));
  const ids = new Set(workflow.nodes.map((node) => node.id));
  for (const edge of workflow.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      problems.push(`Edge ${edge.id} connects a node that doesn't exist.`);
    }
  }

  if (!workflow.nodes.some((node) => node.data.kind === "trigger")) {
    problems.push("Add a trigger node to start the workflow.");
  }

  return { workflow, problems: [...new Set(problems)] };
}
