import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { effortSubmenu, modelSubmenu } from "#lib/client/editor/menu/nodes/shared.ts";

export const classifyItems: NodeMenuItems<"classify"> = (context) => [
  { type: "action", label: "Edit categories", run: () => context.openSettings("categories") },
  modelSubmenu(context, context.config.model, (model) => context.updateConfig({ model })),
  effortSubmenu(context.config.effort, (effort) => context.updateConfig({ effort })),
];
