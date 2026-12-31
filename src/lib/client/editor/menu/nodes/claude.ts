import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { effortSubmenu, modelSubmenu } from "#lib/client/editor/menu/nodes/shared.ts";

export const claudeItems: NodeMenuItems<"claude"> = (context) => [
  modelSubmenu(context, context.config.model, (model) => context.updateConfig({ model })),
  effortSubmenu(context.config.effort, (effort) => context.updateConfig({ effort })),
  {
    type: "checkbox",
    label: "Show thinking",
    checked: context.config.showThinking,
    toggle: (showThinking) => context.updateConfig({ showThinking }),
  },
  {
    type: "checkbox",
    label: "Web search",
    checked: context.config.webSearch,
    toggle: (webSearch) => context.updateConfig({ webSearch }),
  },
  {
    type: "checkbox",
    label: "Web fetch",
    checked: context.config.webFetch,
    toggle: (webFetch) => context.updateConfig({ webFetch }),
  },
];
