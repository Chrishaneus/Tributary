import { renderTemplate, withNamedInputs, type ItemVars } from "#lib/server/engine/template.ts";
import type { NodeInput, NodeResult, RunContext } from "#lib/server/engine/types.ts";
import { NODE_RUNNERS } from "#lib/server/node-runners/index.ts";
import type { NodeRunner } from "#lib/server/node-runners/types.ts";
import type { NodeKind, WorkflowNode } from "#lib/common/types.ts";

/** Runs a single node on its input. */
export async function executeNode({
  node,
  input,
  inputs,
  context,
  signal,
  vars,
}: {
  node: WorkflowNode;
  input: string;
  inputs: NodeInput[];
  context: RunContext;
  signal: AbortSignal;
  vars?: ItemVars;
}): Promise<NodeResult> {
  // Placeholders see the node's connected inputs by name too: {{inputs.<name>}}.
  const outputs = withNamedInputs(context.outputs, inputs);
  const fill = (text: string) => renderTemplate({ template: text, input, outputs, vars });

  // The table pairs each kind with its own settings; TypeScript can't follow that through the union.
  const run = NODE_RUNNERS[node.data.kind] as NodeRunner<NodeKind>;
  return run(node.data.config, { node, input, inputs, outputs, context, signal, vars, fill });
}
