// A small interface for other model makers' chat APIs (OpenAI-compatible servers and Gemini): text,
// streaming, JSON output, tool calls and token use. Claude's own features (web tools, prompt caching,
// thinking summaries, refusal fallbacks) have no counterpart here.
import type { ChatRequest, ChatReply } from "#lib/server/providers/types.ts";
import { errorDetail, readReply } from "#lib/server/http-reply.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";
import type { ProviderConfig } from "#lib/common/providers/types.ts";

/** A provider's refusal of a request, with its HTTP status (404 for an unknown model, 503 when overloaded). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Addresses and keys of these providers come from the settings and .env, never from a workflow, so a
 * server on this machine or the local network (Ollama, LM Studio) is allowed even with HTTP_BLOCK_PRIVATE.
 * Cloud metadata addresses stay blocked.
 */
export const PROVIDER_POLICY: NetworkPolicy = { blockPrivate: false, allowedHosts: [] };

/** Reads a server-sent events body, calling `onData` with each event's data. */
export async function readEvents(
  response: Response,
  onData: (data: string) => void,
): Promise<void> {
  if (!response.body) {
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  const flush = (block: string) => {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data) {
      onData(data);
    }
  };

  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let end: RegExpExecArray | null;
    while ((end = /\r?\n\r?\n/.exec(buffer))) {
      flush(buffer.slice(0, end.index));
      buffer = buffer.slice(end.index + end[0].length);
    }
  }

  if (buffer.trim()) {
    flush(buffer);
  }
}

/** What to check after a failed reply, as a sentence to add to its error, or nothing. */
function failureHint(status: number): string {
  if (status === 401 || status === 403) {
    return " Check the provider's API key under Settings › Providers.";
  }

  if (status === 404) {
    return " The model may not exist on this provider.";
  }

  return "";
}

/** The error message of a failed reply: the provider's own words when it gives them. */
export async function failure(
  response: Response,
  name: string,
): Promise<ProviderError> {
  const reply = await readReply(response).catch(() => ({ text: "", data: {} }));
  const message = errorDetail(reply, 300);

  return new ProviderError(
    `${name} refused the request (${response.status}): ${message}${failureHint(response.status)}`,
    response.status,
  );
}

/** Sends a chat request to an OpenAI-compatible or Gemini provider. */
export async function runChatModel({
  provider,
  request,
  onText,
  signal,
}: {
  provider: ProviderConfig;
  request: ChatRequest;
  onText: (delta: string) => void;
  signal: AbortSignal;
}): Promise<ChatReply> {
  if (!request.model.trim()) {
    throw new Error("Choose the model to use.");
  }

  if (provider.kind === "openai") {
    const { chatOpenAI } = await import("#lib/server/providers/openai.ts");
    return chatOpenAI({
      provider,
      request,
      onText,
      signal,
    });
  }

  if (provider.kind === "gemini") {
    const { chatGemini } = await import("#lib/server/providers/gemini.ts");
    return chatGemini({
      provider,
      request,
      onText,
      signal,
    });
  }

  throw new Error(`${provider.kind} isn't a chat provider.`);
}
