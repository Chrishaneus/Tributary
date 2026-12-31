import { branchesOf, hasErrorBranch } from "#lib/common/nodes/branches.ts";
import { ERROR_BRANCH } from "#lib/common/constants/branches.ts";
import { inputNodes, referencedInputNames, referencedNodeIds, upstreamOf } from "#lib/common/nodes/graph.ts";
import { canRetry, canRunPerItem, needsInput, templatedText } from "#lib/common/nodes/specs/index.ts";
import type { Workflow, WorkflowNode } from "#lib/common/types.ts";
import { MAX_RETRIES, MAX_TIMEOUT_SECONDS } from "#lib/common/constants/limits.ts";
import { inRange, wholeNumberInRange, type Report } from "#lib/common/validation/setting-checks.ts";

type NodesAndEdges = Pick<Workflow, "nodes" | "edges">;

function checkRetries(
  node: WorkflowNode,
  at: Report,
): void {
  const { data } = node;
  if (!canRetry(data)) {
    return;
  }

  const { retries, timeoutSeconds } = data.config;
  if (!wholeNumberInRange(retries, 0, MAX_RETRIES)) {
    at("error", `Retries must be a whole number from 0 to ${MAX_RETRIES}.`);
  }

  if (!inRange(timeoutSeconds, 0, MAX_TIMEOUT_SECONDS)) {
    at("error", `Timeout must be from 0 to ${MAX_TIMEOUT_SECONDS} seconds.`);
  }
}

function checkConnections(
  node: WorkflowNode,
  workflow: NodesAndEdges,
  at: Report,
): void {
  const { data } = node;
  const hasInput = workflow.edges.some((edge) => edge.target === node.id);

  if (data.kind !== "trigger" && !hasInput) {
    at(
      needsInput(data.kind) ? "error" : "warning",
      "Nothing is connected to this node's input, so it runs with empty input.",
    );
  }

  // Connections from a branching node must start at one of its current branches, for example after a
  // Switch case was renamed or removed.
  const branches = branchesOf(data);
  const allOutgoing = workflow.edges.filter((edge) => edge.source === node.id);
  const errorEdges = allOutgoing.filter((edge) => edge.sourceHandle === ERROR_BRANCH);
  const outgoing = allOutgoing.filter((edge) => edge.sourceHandle !== ERROR_BRANCH);

  if (hasErrorBranch(data)) {
    if (errorEdges.length === 0) {
      at("warning", "The error branch isn't connected, so a failure here ends this path.");
    }
  } else if (errorEdges.length > 0) {
    at("error", "A connection starts from the error branch, which is switched off. Switch it on or remove it.");
  }

  if (branches) {
    const ids = new Set(branches.map((branch) => branch.id));
    if (outgoing.some((edge) => !edge.sourceHandle || !ids.has(edge.sourceHandle))) {
      at("error", "A connection starts from a branch that no longer exists. Reconnect it to one of the branches.");
    }

    if (data.kind !== "condition" && outgoing.length === 0) {
      at("warning", "None of the branches is connected.");
    }
  }
}

function checkItemPlaceholders(
  node: WorkflowNode,
  at: Report,
): void {
  const { data } = node;
  // {{item}} only means something when the node runs once per list item.
  const perItem = canRunPerItem(data) && data.config.forEach;
  const usesItem = templatedText(node).some((text) => /\{\{\s*(item|index)\s*\}\}/.test(text));
  if (perItem && !usesItem) {
    at("warning", "Runs once per item but never uses {{item}}, so every item gets the same request.");
  }

  if (!perItem && usesItem) {
    at("warning", '{{item}} and {{index}} are only filled in when "Run once per item" is on.');
  }
}

function checkReferences({
  node,
  workflow,
  ids,
  at,
}: {
  node: WorkflowNode;
  workflow: NodesAndEdges;
  ids: Set<string>;
  at: Report;
}): void {
  // Placeholders must point at nodes that run earlier.
  const upstream = upstreamOf(workflow, node.id);
  // {{inputs.<name>}} must name a node connected straight into this one, by its name or id.
  const inputs = inputNodes(workflow, node.id);
  const reported = new Set<string>();
  for (const text of templatedText(node)) {
    for (const ref of referencedNodeIds(text)) {
      if (!ids.has(ref)) {
        at("error", `{{node.${ref}}} refers to a node that doesn't exist.`);
      } else if (!upstream.has(ref)) {
        at("error", `{{node.${ref}}} refers to a node that doesn't run before this one.`);
      }
    }

    for (const name of referencedInputNames(text)) {
      const key = name.toLowerCase();
      if (reported.has(key)) {
        continue;
      }

      reported.add(key);
      const byName = inputs.filter((node) => node.data.label.trim().toLowerCase() === key);
      const byId = inputs.filter((node) => node.id.toLowerCase() === key);
      if (!byName.length && !byId.length) {
        at(
          "error",
          inputs.length
            ? `{{inputs.${name}}}: no connected node is named "${name}". Connected: ${inputs.map((node) => `"${node.data.label}"`).join(", ")}.`
            : `{{inputs.${name}}}: nothing is connected to this node.`,
        );
      } else if (byName.length > 1) {
        at(
          "warning",
          `{{inputs.${name}}}: ${byName.length} connected nodes are named "${name}"; rename one, or use its id.`,
        );
      }
    }
  }
}

/**
 * Checks that apply to every node: its connections, retry and timeout settings, and the placeholders in its
 * text fields. `ids` holds every node id in the workflow.
 */
export function checkNodeWiring({
  node,
  workflow,
  ids,
  at,
}: {
  node: WorkflowNode;
  workflow: NodesAndEdges;
  ids: Set<string>;
  at: Report;
}): void {
  checkRetries(node, at);
  checkConnections(node, workflow, at);
  checkItemPlaceholders(node, at);

  // Secrets are only filled in where they go to the called service, never into prompts or outputs.
  if (node.data.kind !== "http" && templatedText(node).some((text) => /\{\{\s*secret\./.test(text))) {
    at("error", "{{secret.…}} only works in HTTP request nodes.");
  }

  checkReferences({
    node,
    workflow,
    ids,
    at,
  });
}
