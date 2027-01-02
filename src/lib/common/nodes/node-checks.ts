import {
  branchesOf,
  canGoOnAfterFailure,
  hasErrorBranch,
} from "#lib/common/nodes/branches.ts";
import {
  ERROR_BRANCH,
  MAX_RETRIES,
  MAX_TIMEOUT_SECONDS,
} from "#lib/common/constants";
import {
  inputNodes,
  referencedInputNames,
  referencedNodeIds,
  upstreamOf,
} from "#lib/common/nodes/graph.ts";
import {
  canRetry,
  canRunPerItem,
  needsInput,
  templatedText,
} from "#lib/common/nodes/specs";
import type {
  Connections,
  WorkflowNode,
  Report,
} from "#lib/common/types";
import { inRange, wholeNumberInRange } from "#lib/common/validation/setting-checks.ts";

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
  {
    into,
    from,
  }: Connections,
  at: Report,
): void {
  const { data } = node;
  const hasInput = into.has(node.id);

  if (data.kind !== "trigger" && !hasInput) {
    at(
      needsInput(data.kind) ? "error" : "warning",
      "Nothing is connected to this node's input, so it runs with empty input.",
    );
  }

  // Connections from a branching node must start at one of its current branches, for example after a
  // Switch case was renamed or removed.
  const branches = branchesOf(data);
  const allOutgoing = from.get(node.id) ?? [];
  const errorEdges = allOutgoing.filter((edge) => edge.sourceHandle === ERROR_BRANCH);
  const outgoing = allOutgoing.filter((edge) => edge.sourceHandle !== ERROR_BRANCH);

  if (hasErrorBranch(data)) {
    if (errorEdges.length === 0) {
      at("warning", "The error branch isn't connected, so a failure here ends this path.");
    }
  } else if (errorEdges.length > 0) {
    at("error", "A connection starts from the error branch, which is switched off. Switch it on or remove it.");
  }

  if (data.goOnAfterFailure && !canGoOnAfterFailure(data)) {
    at("error", "This node can't go on after a failure, because then no branch is picked. Use its error branch.");
  } else if (data.goOnAfterFailure && data.errorBranch) {
    at("error", "After a failure, a node either goes on or goes down its error branch. Choose one.");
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
  { data }: WorkflowNode,
  texts: string[],
  at: Report,
): void {
  // {{item}} only means something when the node runs once per list item.
  const perItem = canRunPerItem(data) && data.config.forEach;
  const usesItem = texts.some((text) => /\{\{\s*(item(\.[\w.-]+)?|index)\s*\}\}/.test(text));
  if (perItem && !usesItem) {
    at("warning", "Runs once per item but never uses {{item}}, so every item gets the same request.");
  }

  if (!perItem && usesItem) {
    at("warning", '{{item}} and {{index}} are only filled in when "Run once per item" is on.');
  }
}

function checkReferences({
  node,
  texts,
  connections,
  at,
}: {
  node: WorkflowNode;
  texts: string[];
  connections: Connections;
  at: Report;
}): void {
  // Placeholders must point at nodes that run earlier. Looked up only for the nodes that have one.
  let upstream: Set<string> | undefined;
  // {{inputs.<name>}} must name a node connected straight into this one, by its name or id.
  const inputs = inputNodes(connections, node.id);
  const reported = new Set<string>();
  for (const text of texts) {
    for (const ref of referencedNodeIds(text)) {
      if (!connections.byId.has(ref)) {
        at("error", `{{node.${ref}}} refers to a node that doesn't exist.`);
        continue;
      }

      upstream ??= upstreamOf(connections, node.id);
      if (!upstream.has(ref)) {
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
 * text fields.
 */
export function checkNodeWiring(
  node: WorkflowNode,
  connections: Connections,
  at: Report,
): void {
  const texts = templatedText(node);

  checkRetries(node, at);
  checkConnections(node, connections, at);
  checkItemPlaceholders(node, texts, at);

  // Secrets are only filled in where they go to the called service, never into prompts or outputs.
  if (node.data.kind !== "http" && texts.some((text) => /\{\{\s*secret\./.test(text))) {
    at("error", "{{secret.…}} only works in HTTP request nodes.");
  }

  checkReferences({
    node,
    texts,
    connections,
    at,
  });
}
