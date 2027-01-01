import type { TextResult, ItemVariables } from "#lib/server/engine/types.ts";
import { renderTemplate, renderTemplateWithSecrets } from "#lib/server/engine/template.ts";
import { readTextUpTo } from "#lib/server/http/http-reply.ts";
import { htmlToText } from "#lib/server/nodes/web/html-text.ts";
import { guardedFetch, networkPolicy } from "#lib/server/security";
import type { HttpConfig } from "#lib/common/types";

const HTTP_DEFAULT_TIMEOUT_MS = 30_000;
const HTTP_MAX_CHARACTERS = 500_000;
/** Enough for that many characters, which take up to four bytes each. */
const HTTP_MAX_BYTES = HTTP_MAX_CHARACTERS * 4;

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
  // Error messages quote the URL with its secrets left as placeholders, so values never show up in run
  // logs or history. Secrets are filled only where the node's settings name them, never from the input.
  const urlWithoutSecrets = renderTemplate({
    template: config.url,
    input,
    outputs,
    variables,
  }).trim();
  if (!/^(https?:\/\/|\{\{\s*secret\.)/i.test(urlWithoutSecrets)) {
    throw new Error(`URL must start with http:// or https:// (got "${urlWithoutSecrets}")`);
  }

  const url = renderTemplateWithSecrets({
    template: config.url,
    input,
    outputs,
    variables,
  }).trim();
  try {
    new URL(url);
  } catch {
    throw new Error(`"${urlWithoutSecrets}" isn't a valid URL.`);
  }

  let headers: Record<string, string> = {};
  if (config.headers.trim()) {
    // A secret's value goes inside a JSON string, so it's escaped to keep the JSON valid.
    const text = renderTemplateWithSecrets({
      template: config.headers,
      input,
      outputs,
      variables,
      escape: (text) => JSON.stringify(text).slice(1, -1),
    });
    try {
      headers = JSON.parse(text);
    } catch {
      throw new Error('Headers must be a JSON object, for example {"Accept": "application/json"}');
    }

    headers = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, String(value)]));
  }

  const body =
    config.method === "GET"
      ? undefined
      : renderTemplateWithSecrets({
          template: config.body,
          input,
          outputs,
          variables,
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
