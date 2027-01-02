// Runs the kinds that start, steer and end a run.
import type {
  ApprovalConfig,
  CallConfig,
  CodeConfig,
  ConditionConfig,
  SwitchConfig,
  TriggerConfig,
} from "#lib/common/types";
import { callWorkflow } from "#lib/server/engine/call-workflow.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import { askPerson } from "#lib/server/node-runners/ask-person.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { mergeInputs } from "#lib/server/nodes/data/data.ts";
import { runCode } from "#lib/server/nodes/logic/code.ts";
import { evaluateCondition } from "#lib/server/nodes/logic/condition.ts";
import { chooseBranch } from "#lib/server/nodes/logic/switch.ts";

function runTriggerNode(
  config: TriggerConfig,
  run: NodeRun,
): NodeResult {
  const { context } = run;
  return {
    output:
      context.triggerInput !== undefined && context.triggerInput !== "" ? context.triggerInput : config.sampleInput,
  };
}

async function runCodeNode(
  config: CodeConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input } = run;
  const result = await runCode(config.code, input, config.timeoutSeconds);

  return { output: result.text, meta: result.meta };
}

function runCallNode(
  config: CallConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { node, context, signal, fill } = run;
  return callWorkflow({
    id: config.workflowId,
    input: fill(config.input),
    context,
    signal,
    onProgress: (text) =>
      context.emit({
        type: "node-progress",
        nodeId: node.id,
        text,
      }),
  });
}

async function runApprovalNode(
  config: ApprovalConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, fill } = run;
  const message = fill(config.message);
  const decision = await askPerson(run, message, config.timeoutMinutes);
  const branch = decision.approved ? "approved" : "rejected";

  return { output: input, meta: { branch, note: decision.note }, branch };
}

function runSwitchNode(
  config: SwitchConfig,
  run: NodeRun,
): NodeResult {
  const { input } = run;
  const { branch, matched } = chooseBranch(config, input);

  return { output: input, meta: { branch, matched }, branch };
}

function runConditionNode(
  config: ConditionConfig,
  run: NodeRun,
): NodeResult {
  const { input } = run;
  const branch = evaluateCondition(config, input) ? "true" : "false";

  return { output: input, meta: { branch }, branch };
}

export const logicRunners: RunnersOf<
  "trigger" | "condition" | "switch" | "approval" | "call" | "merge" | "wait" | "code" | "template" | "output"
> = {
  trigger: runTriggerNode,
  condition: runConditionNode,
  switch: runSwitchNode,
  approval: runApprovalNode,
  call: runCallNode,
  merge: (
    config,
    { inputs },
  ) => mergeInputs(config, inputs),
  wait: async (
    config,
    {
      input,
      signal,
    },
  ) => {
    await sleep(config.seconds * 1000, signal);
    return { output: input, meta: { waitedSeconds: config.seconds } };
  },
  code: runCodeNode,
  template: (
    config,
    { fill },
  ) => ({ output: fill(config.template) }),
  output: (
    _config,
    { input },
  ) => ({ output: input }),
};
