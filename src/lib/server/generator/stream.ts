// Streams a generator's progress as newline-delimited JSON: its events as they happen, then one
// { type: "result", result } or { type: "error", message }. The client closing the request stops the work.
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";
import type { GenerateEvent } from "#lib/common/types.ts";

/** Whether the request asks for the streamed form. */
export const wantsStream = (request: Request) =>
  request.headers.get("accept")?.includes("application/x-ndjson") ?? false;

export function streamed<T>(
  request: Request,
  work: (signal: AbortSignal, emit: (event: GenerateEvent) => void) => Promise<T>,
): Response {
  const encoder = new TextEncoder();
  const controller = new AbortController();

  request.signal.addEventListener("abort", () => controller.abort());

  const body = new ReadableStream<Uint8Array>({
    async start(stream) {
      const send = (value: unknown) => {
        if (!controller.signal.aborted) {
          stream.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
        }
      };
      try {
        send({
          type: "result",
          result: await work(controller.signal, send),
        });
      } catch (error) {
        send({
          type: "error",
          message: hideSecrets(describeClaudeError(error)),
        });
      }

      try {
        stream.close();
      } catch {
        // The client already went away.
      }
    },
    cancel() {
      controller.abort();
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
