import { aiSpecs } from "#lib/common/nodes/specs/ai.ts";
import { cloudSpecs } from "#lib/common/nodes/specs/cloud.ts";
import { connectSpecs } from "#lib/common/nodes/specs/connect.ts";
import { listSpecs } from "#lib/common/nodes/specs/lists.ts";
import { logicSpecs } from "#lib/common/nodes/specs/logic.ts";
import { messagingSpecs } from "#lib/common/nodes/specs/messaging.ts";
import { socialSpecs } from "#lib/common/nodes/specs/social.ts";
import type {
  CheckedNode,
  DataOf,
  ModelKind,
  NodeSpec,
  PerItemKind,
  RetryKind,
  SpecsOf,
} from "#lib/common/nodes/specs/types.ts";
import type { NodeKind, WorkflowNode, WorkflowNodeData } from "#lib/common/types.ts";
import type { Report } from "#lib/common/validation/setting-checks.ts";

/** Every node kind: the settings that take placeholders or fixed choices, what it can do, and its checks. */
export const NODE_SPECS: SpecsOf<NodeKind> = {
  ...logicSpecs,
  ...aiSpecs,
  ...connectSpecs,
  ...cloudSpecs,
  ...messagingSpecs,
  ...socialSpecs,
  ...listSpecs,
};

// The table pairs each kind with its own settings; TypeScript can't follow that through the union.
const specOf = (kind: NodeKind) => NODE_SPECS[kind] as NodeSpec<NodeKind>;

/** Whether a node runs on a model, chosen in its settings. */
export const hasModel = (data: WorkflowNodeData): data is DataOf<ModelKind> => specOf(data.kind).hasModel === true;

/** Whether a node has the retry and time limit settings. */
export const canRetry = (data: WorkflowNodeData): data is DataOf<RetryKind> => specOf(data.kind).canRetry === true;

/** Whether a node can run once per item of a list. */
export const canRunPerItem = (data: WorkflowNodeData): data is DataOf<PerItemKind> =>
  specOf(data.kind).canRunPerItem === true;

/** Whether a node with nothing connected to its input is a mistake. */
export const needsInput = (kind: NodeKind) => specOf(kind).needsInput === true;

/** The settings of a kind that take one of a few values, with those values. */
export const choicesOf = (kind: NodeKind) => (specOf(kind).choices ?? {}) as Record<string, readonly string[]>;

/** Text fields of a node that may contain placeholders. */
export function templatedText({ data }: WorkflowNode): string[] {
  const { templated = [] } = specOf(data.kind);
  if (typeof templated === "function") {
    return templated(data.config);
  }

  const config = data.config as unknown as Record<string, string>;

  return templated.map((field) => config[field]);
}

/** Checks the settings of one node, by kind. */
export function checkNodeSettings(
  place: CheckedNode,
  at: Report,
): void {
  const { data } = place.node;
  specOf(data.kind).check?.(data.config, at, place);
}
