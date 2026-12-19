import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";

export const triggerItems: NodeMenuItems<"trigger"> = (ctx) => [
  { type: "action", label: "Run workflow", shortcut: "Ctrl+Enter", run: () => ctx.run() },
];

export const codeItems: NodeMenuItems<"code"> = (ctx) => [
  { type: "action", label: "Edit code", run: () => ctx.openSettings("code") },
];

export const callItems: NodeMenuItems<"call"> = (ctx) => {
  const target = ctx.savedWorkflows.find((w) => w.id === ctx.config.workflowId);
  return [
    {
      type: "action",
      label: target ? `Open "${target.name}"` : "Open the called workflow",
      disabled: target ? false : "Pick a saved workflow first",
      run: () => ctx.openWorkflow(ctx.config.workflowId),
    },
  ];
};

const DURATIONS = [
  { value: "5", label: "5 seconds" },
  { value: "30", label: "30 seconds" },
  { value: "60", label: "1 minute" },
  { value: "300", label: "5 minutes" },
  { value: "3600", label: "1 hour" },
];

export const waitItems: NodeMenuItems<"wait"> = (ctx) => {
  const value = String(ctx.config.seconds);
  const options = DURATIONS.some((d) => d.value === value)
    ? DURATIONS
    : [...DURATIONS, { value, label: `${value} seconds` }];
  return [
    {
      type: "submenu",
      label: "Wait for",
      entries: [
        { type: "radio", label: "Wait for", value, options, set: (v) => ctx.updateConfig({ seconds: Number(v) }) },
      ],
    },
  ];
};
