import type { MenuTools } from "#lib/client/editor/menu/node-context.ts";
import { isOpenableUrl } from "#lib/client/editor/menu/node-context.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
import type { Effort } from "#lib/common/types.ts";

const EFFORTS: { value: Effort; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high" },
  { value: "max", label: "Max" },
];

/** "Model ›" with the models on offer, plus the node's own model when it isn't one of them. */
export function modelSubmenu(ctx: MenuTools, model: string, set: (model: string) => void): MenuEntry {
  const options = ctx.models.map((m) => ({ value: m.id, label: m.label }));
  if (!options.some((o) => o.value === model)) options.push({ value: model, label: model });
  return { type: "submenu", label: "Model", entries: [{ type: "radio", label: "Model", value: model, options, set }] };
}

/** "Effort ›", from low to max. */
export function effortSubmenu(effort: Effort, set: (effort: Effort) => void): MenuEntry {
  return {
    type: "submenu",
    label: "Effort",
    entries: [{ type: "radio", label: "Effort", value: effort, options: EFFORTS, set: (v) => set(v as Effort) }],
  };
}

/** "Open URL", greyed out until the address is a complete web address. */
export function openUrlEntry(ctx: MenuTools, url: string, label = "Open URL"): MenuEntry {
  return {
    type: "action",
    label,
    disabled: isOpenableUrl(url) ? false : "Needs a complete http(s) address without {{placeholders}}",
    run: () => ctx.openUrl(url.trim()),
  };
}
