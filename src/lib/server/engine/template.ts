/** Values for `{{item}}` and `{{index}}` while a node runs once per list item. */
export type ItemVars = { item: string; index: string };

/**
 * Replaces `{{input}}`, `{{node.<id>}}`, and (in "once per item" mode) `{{item}}` and `{{index}}`.
 * Unknown node ids become empty strings; `{{item}}` outside that mode is left as written.
 */
export function renderTemplate(template: string, input: string, outputs: Map<string, string>, vars?: ItemVars): string {
  return template.replace(/\{\{\s*(input|item|index|node\.([\w-]+))\s*\}\}/g, (match, key: string, nodeId?: string) => {
    if (key === "input") return input;
    if (key === "item" || key === "index") return vars ? vars[key] : match;
    return outputs.get(nodeId ?? "") ?? "";
  });
}
