import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";

export const switchItems: NodeMenuItems<"switch"> = (ctx) => [
  { type: "action", label: "Edit cases", run: () => ctx.openSettings("cases") },
];
