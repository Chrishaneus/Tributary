import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { effortSubmenu, modelSubmenu } from "#lib/client/editor/menu/nodes/shared.ts";

export const classifyItems: NodeMenuItems<"classify"> = (ctx) => [
  { type: "action", label: "Edit categories", run: () => ctx.openSettings("categories") },
  modelSubmenu(ctx, ctx.config.model, (model) => ctx.updateConfig({ model })),
  effortSubmenu(ctx.config.effort, (effort) => ctx.updateConfig({ effort })),
];
