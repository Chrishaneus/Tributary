import type { MenuTools } from "#lib/client/editor/menu/node-context.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
import type { Effort } from "#lib/common/types.ts";

/** Web addresses that can be opened as they are: http(s), and no {{placeholders}} left to fill in. */
const isOpenableUrl = (url: string) => /^https?:\/\/\S+$/i.test(url.trim()) && !url.includes("{{");

const EFFORTS: {
  value: Effort;
  label: string;
}[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high" },
  { value: "max", label: "Max" },
];

/**
 * The model choices of a menu: the workflow default (an empty model) first, then the models on offer,
 * then `current` when it's a model that isn't on offer.
 */
export function modelOptions(
  models: {
    id: string;
    label: string;
  }[],
  defaultLabel: string,
  current?: string,
): {
  value: string;
  label: string;
}[] {
  const options = [
    { value: "", label: defaultLabel },
    ...models.map((model) => ({ value: model.id, label: model.label })),
  ];
  if (current && !options.some((option) => option.value === current)) {
    options.push({
      value: current,
      label: current,
    });
  }

  return options;
}

/** "Model ›" with the workflow default and the models on offer. */
export function modelSubmenu(
  context: MenuTools,
  model: string,
  set: (model: string) => void,
): MenuEntry {
  const value = model.trim();
  const options = modelOptions(context.models, context.defaultModelLabel, value);

  return { type: "submenu", label: "Model", entries: [{ type: "radio", label: "Model", value, options, set }] };
}

/** "Effort ›", from low to max. */
export function effortSubmenu(
  effort: Effort,
  set: (effort: Effort) => void,
): MenuEntry {
  return {
    type: "submenu",
    label: "Effort",
    entries: [
      { type: "radio", label: "Effort", value: effort, options: EFFORTS, set: (chosen) => set(chosen as Effort) },
    ],
  };
}

/** "Open URL", greyed out until the address is a complete web address. */
export function openUrlEntry(
  context: MenuTools,
  url: string,
  label = "Open URL",
): MenuEntry {
  return {
    type: "action",
    label,
    disabled: isOpenableUrl(url) ? false : "Needs a complete http(s) address without {{placeholders}}",
    run: () => context.openUrl(url.trim()),
  };
}
