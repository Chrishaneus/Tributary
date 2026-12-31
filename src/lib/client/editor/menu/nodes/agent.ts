import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { effortSubmenu, modelSubmenu } from "#lib/client/editor/menu/nodes/shared.ts";
import type { AgentConfig } from "#lib/common/types.ts";

/** The Agent's tools, as named in its settings. */
const TOOLS: {
  key: keyof AgentConfig & ("httpTool" | "pageTool" | "gitTool" | "webSearch" | "webFetch");
  label: string;
}[] = [
  { key: "httpTool", label: "HTTP requests" },
  { key: "pageTool", label: "Read web pages" },
  { key: "gitTool", label: "Read GitHub, GitLab and Phabricator" },
  { key: "webSearch", label: "Web search" },
  { key: "webFetch", label: "Web fetch" },
];

export const agentItems: NodeMenuItems<"agent"> = (context) => [
  modelSubmenu(context, context.config.model, (model) => context.updateConfig({ model })),
  effortSubmenu(context.config.effort, (effort) => context.updateConfig({ effort })),
  {
    type: "submenu",
    label: "Tools",
    entries: TOOLS.map(({ key, label }) => ({
      type: "checkbox" as const,
      label,
      checked: context.config[key] === true,
      toggle: (on: boolean) => context.updateConfig({ [key]: on }),
    })),
  },
];
