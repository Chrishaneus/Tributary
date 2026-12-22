import { fillSecrets } from "#lib/server/security/secrets.ts";

/** Values for `{{item}}` and `{{index}}` while a node runs once per list item. */
export type ItemVars = { item: string; index: string };

const PLACEHOLDER = /\{\{\s*(input|item|index|node\.([\w-]+)|secret\.[A-Za-z0-9_]+)\s*\}\}/g;

/**
 * Replaces `{{input}}`, `{{node.<id>}}`, and (in "once per item" mode) `{{item}}` and `{{index}}`.
 * Unknown node ids become empty strings; `{{item}}` outside that mode is left as written, and so is
 * `{{secret.NAME}}` (see renderTemplateWithSecrets).
 */
export function renderTemplate(template: string, input: string, outputs: Map<string, string>, vars?: ItemVars): string {
  return render(template, input, outputs, vars, (match) => match);
}

/**
 * Like renderTemplate, but also fills in `{{secret.NAME}}` from the environment. It's one pass over
 * the template, so only placeholders the workflow's author wrote are filled: a `{{secret.NAME}}` that
 * arrives in the input or a node's output stays as text, and can't pull a secret into the request.
 * `escape` is applied to each secret's value, such as JSON escaping inside a JSON template.
 */
export function renderTemplateWithSecrets(
  template: string,
  input: string,
  outputs: Map<string, string>,
  vars?: ItemVars,
  escape: (value: string) => string = (value) => value,
): string {
  return render(template, input, outputs, vars, (match) => escape(fillSecrets(match)));
}

function render(
  template: string,
  input: string,
  outputs: Map<string, string>,
  vars: ItemVars | undefined,
  secret: (match: string) => string,
): string {
  if (!template.includes("{{")) return template;
  return template.replace(PLACEHOLDER, (match, key: string, nodeId?: string) => {
    if (key === "input") return input;
    if (key === "item" || key === "index") return vars ? vars[key] : match;
    if (key.startsWith("secret.")) return secret(match);
    return outputs.get(nodeId ?? "") ?? "";
  });
}
