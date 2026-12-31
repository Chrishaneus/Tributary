import type { TextResult } from "#lib/server/engine/types.ts";
import { renderTemplate, renderTemplateWithSecrets, type ItemVars } from "#lib/server/engine/template.ts";
import { htmlToText } from "#lib/server/nodes/html-text.ts";
import { guardedFetch } from "#lib/server/security/network-guard.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import type { HttpConfig } from "#lib/common/types.ts";

const HTTP_DEFAULT_TIMEOUT_MS = 30_000;
const HTTP_MAX_CHARS = 500_000;

/** Runs an HTTP request node. */
export async function runHttp({
  config,
  input,
  outputs,
  signal,
  vars,
}: {
  config: HttpConfig;
  input: string;
  outputs: Map<string, string>;
  signal: AbortSignal;
  vars?: ItemVars;
}): Promise<TextResult> {
  // Error messages quote the URL with its secrets left as placeholders, so values never show up in run
  // logs or history. Secrets are filled only where the node's settings name them, never from the input.
  const urlWithoutSecrets = renderTemplate({ template: config.url, input, outputs, vars }).trim();
  if (!/^(https?:\/\/|\{\{\s*secret\.)/i.test(urlWithoutSecrets)) {
    throw new Error(`URL must start with http:// or https:// (got "${urlWithoutSecrets}")`);
  }

  const url = renderTemplateWithSecrets({ template: config.url, input, outputs, vars }).trim();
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
      vars,
      escape: (v) => JSON.stringify(v).slice(1, -1),
    });
    try {
      headers = JSON.parse(text);
    } catch {
      throw new Error('Headers must be a JSON object, for example {"Accept": "application/json"}');
    }

    headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)]));
  }

  const body =
    config.method === "GET" ? undefined : renderTemplateWithSecrets({ template: config.body, input, outputs, vars });

  // A node-level timeout, when set, arrives through `signal`; otherwise use the default.
  const timeout = AbortSignal.timeout(
    config.timeoutSeconds > 0 ? config.timeoutSeconds * 1000 + 1000 : HTTP_DEFAULT_TIMEOUT_MS,
  );
  const response = await guardedFetch(
    url,
    { method: config.method, headers, body, signal: AbortSignal.any([signal, timeout]) },
    netPolicy(),
  );
  let text = await response.text();
  const receivedChars = text.length;
  const truncated = receivedChars > HTTP_MAX_CHARS;
  if (truncated) text = text.slice(0, HTTP_MAX_CHARS);
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}: ${text.slice(0, 300)}`);

  const isHtml = /html/i.test(response.headers.get("content-type") ?? "") || /^\s*<(!doctype html|html)/i.test(text);
  if (config.extractText && isHtml) {
    const extracted = htmlToText(text);
    return {
      text: extracted,
      meta: {
        status: response.status,
        truncated,
        receivedChars,
        keptChars: HTTP_MAX_CHARS,
        textChars: extracted.length,
      },
    };
  }

  return { text, meta: { status: response.status, truncated, receivedChars, keptChars: HTTP_MAX_CHARS } };
}
