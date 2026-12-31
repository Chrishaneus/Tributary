import type { NodeMenuItems } from "#lib/client/editor/menu/types.ts";

export const switchItems: NodeMenuItems<"switch"> = (context) => [
  { type: "action", label: "Edit cases", run: () => context.openSettings("cases") },
];
