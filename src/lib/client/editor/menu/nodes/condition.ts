import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";

export const conditionItems: NodeMenuItems<"condition"> = (ctx) => [
  { type: "action", label: "Swap true and false", run: () => ctx.swapOutputs("true", "false") },
];
