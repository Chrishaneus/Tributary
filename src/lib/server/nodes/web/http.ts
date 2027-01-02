import type { HttpConfig } from "#lib/common/types";
import { renderTemplate, renderTemplateWithSecrets } from "#lib/server/engine/template.ts";
import type { TextResult, ItemVariables } from "#lib/server/engine/types.ts";
import { readTextUpTo } from "#lib/server/http/http-reply.ts";
import { htmlToText } from "#lib/server/nodes/web/html-text.ts";
import { guardedFetch, networkPolicy } from "#lib/server/security";

const HTTP_DEFAULT_TIMEOUT_MS = 30_000;
const HTTP_MAX_CHARACTERS = 500_000;
/** Enough for that many characters, which take up to four bytes each. */
const HTTP_MAX_BYTES = HTTP_MAX_CHARACTERS * 4;

type Values = Pick<Parameters<typeof renderTemplate>[0], "input" | "outputs" | "variables">;

/**
 * The address to call. Error messages quote it with its secrets left as placeholders, so values never show up in run
 * logs or history. Secrets are filled only where the node's settings name them, never from the input.
 */
function addressOf(
  template: string,
  values: Values,
): string {
  const withoutSecrets = renderTemplate({
    template,
    ...values,
  }).trim();
  if (!/^(https?:\/\/|\{\{\s*secret\.)/i.test(withoutSecrets)) {
    throw new Error(`URL must start with http:// or https:// (got "${withoutSecrets}")`);
  }

  const url = renderTemplateWithSecrets({
    template,
    ...values,
  }).trim();
  try {
    new URL(url);
  } catch {
    throw new Error(`"${withoutSecrets}" isn't a valid URL.`);
  }

  return url;
}

function headersOf(
  template: string,
  values: Values,
): Record<string, string> {
  if (!template.trim()) {
    return {};
  }

  // A secret's value goes inside a JSON string, so it's escaped to keep the JSON valid.
  const text = renderTemplateWithSecrets({
    template,
    ...values,
    escape: (text) => JSON.stringify(text).slice(1, -1),
  });
  let headers: Record<string, unknown>;
  try {
    headers = JSON.parse(text);
  } catch {
    throw new Error('Headers must be a JSON object, for example {"Accept": "application/json"}');
  }

  return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, String(value)]));
}

/** Runs an HTTP request node. */
export async function runHttp({
  config,
  input,
  outputs,
  signal,
  variables,
}: {
  config: HttpConfig;
  input: string;
  outputs: Map<string, string>;
  signal: AbortSignal;
  variables?: ItemVariables;
}): Promise<TextResult> {
  const values = { input, outputs, variables };
  const url = addressOf(config.url, values);
  const headers = headersOf(config.headers, values);
  const body =
    config.method === "GET"
      ? undefined
      : renderTemplateWithSecrets({
          template: config.body,
          ...values,
        });

  // A node-level timeout, when set, arrives through `signal`; otherwise use the default.
  const timeout = AbortSignal.timeout(
    config.timeoutSeconds > 0 ? config.timeoutSeconds * 1000 + 1000 : HTTP_DEFAULT_TIMEOUT_MS,
  );
  const response = await guardedFetch(
    url,
    {
      method: config.method,
      headers,
      body,
      signal: AbortSignal.any([signal, timeout]),
    },
    networkPolicy(),
  );
  const reply = await readTextUpTo(response, HTTP_MAX_BYTES);
  const truncated = reply.isCut || reply.text.length > HTTP_MAX_CHARACTERS;
  const text = reply.text.slice(0, HTTP_MAX_CHARACTERS);
  // The whole length isn't known when the download was stopped.
  const receivedChars = reply.isCut ? undefined : reply.text.length;

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}: ${text.slice(0, 300)}`);
  }

  const isHtml = /html/i.test(response.headers.get("content-type") ?? "") || /^\s*<(!doctype html|html)/i.test(text);
  if (config.extractText && isHtml) {
    const extracted = htmlToText(text);
    return {
      text: extracted,
      meta: {
        status: response.status,
        truncated,
        receivedChars,
        keptChars: HTTP_MAX_CHARACTERS,
        textChars: extracted.length,
      },
    };
  }

  return { text, meta: { status: response.status, truncated, receivedChars, keptChars: HTTP_MAX_CHARACTERS } };
}
