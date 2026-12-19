import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { effortSubmenu, modelSubmenu } from "#lib/client/editor/menu/nodes/shared.ts";

export const claudeItems: NodeMenuItems<"claude"> = (ctx) => [
  modelSubmenu(ctx, ctx.config.model, (model) => ctx.updateConfig({ model })),
  effortSubmenu(ctx.config.effort, (effort) => ctx.updateConfig({ effort })),
  {
    type: "checkbox",
    label: "Show thinking",
    checked: ctx.config.showThinking,
    toggle: (showThinking) => ctx.updateConfig({ showThinking }),
  },
  {
    type: "checkbox",
    label: "Web search",
    checked: ctx.config.webSearch,
    toggle: (webSearch) => ctx.updateConfig({ webSearch }),
  },
  {
    type: "checkbox",
    label: "Web fetch",
    checked: ctx.config.webFetch,
    toggle: (webFetch) => ctx.updateConfig({ webFetch }),
  },
];
