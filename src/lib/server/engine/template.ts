import type { MessageSource } from "#lib/common/types";
import type { ItemVariables } from "#lib/server/engine/types.ts";
import { fillSecrets } from "#lib/server/security";

const PLACEHOLDER =
  /\{\{\s*(input|item\.[\w.-]+|item|index|node\.([\w-]+)|inputs\.([^{}]+?)|message\.(?:chat|id|from)|secret\.[A-Za-z0-9_]+)\s*\}\}/g;

/** The key under which a connected input's output is kept in a node's outputs map. */
export const inputKey = (name: string) => `inputs:${name.trim().toLowerCase()}`;

/** A field of an item that's a JSON object, by its path with dots: text as it is, anything else as JSON. */
function fieldOf(
  item: string,
  field: string,
): string {
  let value: unknown;
  try {
    value = JSON.parse(item);
  } catch {
    return "";
  }

  for (const name of field.split(".")) {
    const isOwn = typeof value === "object" && value !== null && Object.hasOwn(value, name);

    value = isOwn ? (value as Record<string, unknown>)[name] : undefined;
  }

  if (value === undefined || value === null) {
    return "";
  }

  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * Replaces `{{input}}`, `{{node.<id>}}`, `{{inputs.<name>}}` (a connected input, by its node's name or
 * id; see withNamedInputs), `{{message.chat}}` and the like (see withMessage), and (in "once per item" mode) `{{item}}`, `{{item.field}}` and `{{index}}`.
 * Unknown node ids become empty strings; `{{item}}` outside that mode is left as written, and so is
 * `{{secret.NAME}}` (see renderTemplateWithSecrets).
 */
export function renderTemplate({
  template,
  input,
  outputs,
  variables,
}: {
  template: string;
  input: string;
  outputs: Map<string, string>;
  variables?: ItemVariables;
}): string {
  return render({
    template,
    input,
    outputs,
    variables,
    secret: (match) => match,
  });
}

/**
 * Like renderTemplate, but also fills in `{{secret.NAME}}` from the environment. It's one pass over
 * the template, so only placeholders the workflow's author wrote are filled: a `{{secret.NAME}}` that
 * arrives in the input or a node's output stays as text, and can't pull a secret into the request.
 * `escape` is applied to each secret's value, such as JSON escaping inside a JSON template.
 */
export function renderTemplateWithSecrets({
  template,
  input,
  outputs,
  variables,
  escape = (value) => value,
}: {
  template: string;
  input: string;
  outputs: Map<string, string>;
  variables?: ItemVariables;
  escape?: (value: string) => string;
}): string {
  return render({
    template,
    input,
    outputs,
    variables,
    secret: (match) => escape(fillSecrets(match)),
  });
}

function render({
  template,
  input,
  outputs,
  variables,
  secret,
}: {
  template: string;
  input: string;
  outputs: Map<string, string>;
  variables?: ItemVariables;
  secret: (match: string) => string;
}): string {
  if (!template.includes("{{")) {
    return template;
  }

  // eslint-disable-next-line max-params -- String.replace passes the match and each group on its own.
  return template.replace(PLACEHOLDER, (match, key: string, nodeId?: string, inputName?: string) => {
    if (key === "input") {
      return input;
    }

    if (inputName !== undefined) {
      return outputs.get(inputKey(inputName)) ?? "";
    }

    if (key.startsWith("item.")) {
      return variables ? fieldOf(variables.item, key.slice("item.".length)) : match;
    }

    if (key === "item" || key === "index") {
      return variables ? variables[key] : match;
    }

    if (key.startsWith("secret.")) {
      return secret(match);
    }

    return outputs.get(nodeId ?? key) ?? "";
  });
}

/**
 * A node's outputs map with its connected inputs added by name and by id, for `{{inputs.<name>}}`. Names
 * match without regard to case; when two inputs share a name, the first connection wins (the checks
 * warn about it).
 */
export function withNamedInputs(
  outputs: Map<string, string>,
  inputs: {
    nodeId: string;
    label: string;
    output: string;
  }[],
): Map<string, string> {
  if (!inputs.length) {
    return outputs;
  }

  const named = new Map(outputs);
  for (const i of inputs) {
    for (const key of [inputKey(i.label), inputKey(i.nodeId)]) {
      if (!named.has(key)) {
        named.set(key, i.output);
      }
    }
  }

  return named;
}

/**
 * A node's outputs map with the message that started the run added, for `{{message.chat}}`, `{{message.id}}`
 * and `{{message.from}}`. They're empty in a run that no message started.
 */
export function withMessage(
  outputs: Map<string, string>,
  message: MessageSource | undefined,
): Map<string, string> {
  if (!message) {
    return outputs;
  }

  return new Map([
    ...outputs,
    ["message.chat", message.chat],
    ["message.id", message.id],
    ["message.from", message.from],
  ]);
}
