import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";

export const conditionItems: NodeMenuItems<"condition"> = (context) => [
  { type: "action", label: "Swap true and false", run: () => context.swapOutputs("true", "false") },
];
