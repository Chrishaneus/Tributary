// The kinds that start, steer and end a run.
import type {
  ApprovalConfig,
  CallConfig,
  CodeConfig,
  MergeConfig,
  SwitchConfig,
  WaitConfig,
} from "#lib/common/types.ts";
import type { CheckedNode, SpecsOf } from "#lib/common/nodes/specs/types.ts";
import { MAX_APPROVAL_MINUTES, MAX_CODE_SECONDS, MAX_WAIT_SECONDS } from "#lib/common/constants/limits.ts";
import { checkCondition } from "#lib/common/nodes/specs/condition.ts";
import { inRange, required, type Report } from "#lib/common/validation/setting-checks.ts";

function checkCall(
  config: CallConfig,
  at: Report,
): void {
  required(config.workflowId, "Choose the workflow to call.", at);
}

function checkMerge(
  _config: MergeConfig,
  at: Report,
  {
    node,
    workflow,
  }: CheckedNode,
): void {
  if (workflow.edges.filter((edge) => edge.target === node.id).length === 1) {
    at("warning", "Only one input is connected; Merge is for combining several.");
  }
}

function checkWait(
  config: WaitConfig,
  at: Report,
): void {
  const { seconds } = config;
  if (!inRange(seconds, 0, MAX_WAIT_SECONDS)) {
    at("error", `Wait between 0 and ${MAX_WAIT_SECONDS} seconds.`);
  }
}

function checkCode(
  config: CodeConfig,
  at: Report,
): void {
  required(config.code, "Write some code.", at);
  if (!inRange(config.timeoutSeconds, 1, MAX_CODE_SECONDS)) {
    at("error", `The time limit must be from 1 to ${MAX_CODE_SECONDS} seconds.`);
  }
}

function checkApproval(
  config: ApprovalConfig,
  at: Report,
): void {
  required(config.message, "Enter what to ask.", at);
  if (!inRange(config.timeoutMinutes, 1, MAX_APPROVAL_MINUTES)) {
    at("error", `Wait between 1 and ${MAX_APPROVAL_MINUTES} minutes.`);
  }
}

function checkSwitch(
  config: SwitchConfig,
  at: Report,
): void {
  if (config.cases.length === 0) {
    at("error", "Add at least one case.");
  }

  const seen = new Set<string>();
  for (const value of config.cases) {
    const key = config.caseSensitive ? value.trim() : value.trim().toLowerCase();
    if (seen.has(key)) {
      at("error", `The case "${value}" is listed twice.`);
    }

    seen.add(key);
  }
}

export const logicSpecs: SpecsOf<
  "trigger" | "condition" | "switch" | "approval" | "call" | "merge" | "wait" | "code" | "template" | "output"
> = {
  trigger: {},
  condition: {
    needsInput: true,
    choices: { mode: ["contains", "equals", "regex", "field"] },
    check: checkCondition,
  },
  switch: {
    needsInput: true,
    choices: { mode: ["equals", "contains"] },
    check: checkSwitch,
  },
  approval: {
    templated: ["message"],
    check: checkApproval,
  },
  call: {
    templated: ["input"],
    check: checkCall,
  },
  merge: {
    choices: { mode: ["object", "list", "text"] },
    check: checkMerge,
  },
  wait: {
    check: checkWait,
  },
  code: {
    check: checkCode,
  },
  template: {
    canRunPerItem: true,
    templated: ["template"],
  },
  output: {
    needsInput: true,
    templated: ["label"],
  },
};
