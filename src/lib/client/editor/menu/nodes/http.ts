import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { openUrlEntry } from "#lib/client/editor/menu/nodes/shared.ts";
import type { HttpConfig } from "#lib/common/types.ts";

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/**
 * The request as a curl command. {{placeholders}}, secrets included, stay as they are: the command
 * never holds a secret's value.
 */
export function curlCommand(config: HttpConfig): string {
  const parts = ["curl"];
  if (config.method !== "GET") {
    parts.push("-X", config.method);
  }

  try {
    const headers = config.headers.trim() ? (JSON.parse(config.headers) as Record<string, unknown>) : {};
    for (const [name, value] of Object.entries(headers)) {
      parts.push("-H", quote(`${name}: ${String(value)}`));
    }
  } catch {
    // Headers that aren't valid JSON are left out; the node's settings point that out.
  }

  if (config.method !== "GET" && config.body.trim()) {
    parts.push("--data-raw", quote(config.body));
  }

  parts.push(quote(config.url));

  return parts.join(" ");
}

export const httpItems: NodeMenuItems<"http"> = (context) => [
  {
    type: "action",
    label: "Copy as curl",
    disabled: context.config.url.trim() ? false : "There's no URL yet",
    run: () => context.copyText(curlCommand(context.config), "the curl command"),
  },
  openUrlEntry(context, context.config.url),
];
