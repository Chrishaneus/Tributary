import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";

export const switchItems: NodeMenuItems<"switch"> = (context) => [
  { type: "action", label: "Edit cases", run: () => context.openSettings("cases") },
];
