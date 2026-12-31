import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";

export const triggerItems: NodeMenuItems<"trigger"> = (context) => [
  { type: "action", label: "Run workflow", shortcut: "Ctrl+Enter", run: () => context.run() },
];

export const codeItems: NodeMenuItems<"code"> = (context) => [
  { type: "action", label: "Edit code", run: () => context.openSettings("code") },
];

export const callItems: NodeMenuItems<"call"> = (context) => {
  const target = context.savedWorkflows.find((workflow) => workflow.id === context.config.workflowId);
  return [
    {
      type: "action",
      label: target ? `Open "${target.name}"` : "Open the called workflow",
      disabled: target ? false : "Pick a saved workflow first",
      run: () => context.openWorkflow(context.config.workflowId),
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

export const waitItems: NodeMenuItems<"wait"> = (context) => {
  const value = String(context.config.seconds);
  const options = DURATIONS.some((duration) => duration.value === value)
    ? DURATIONS
    : [...DURATIONS, { value, label: `${value} seconds` }];

  return [
    {
      type: "submenu",
      label: "Wait for",
      entries: [
        {
          type: "radio",
          label: "Wait for",
          value,
          options,
          set: (seconds) => context.updateConfig({ seconds: Number(seconds) }),
        },
      ],
    },
  ];
};
