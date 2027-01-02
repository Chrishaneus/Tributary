import type { MessageTrigger } from "#lib/common/types";
import { sleep } from "#lib/server/engine/sleep.ts";
import type { ListenerStatus, WebhookService } from "#lib/server/messages/types.ts";
import { hideSecrets } from "#lib/server/security";

const REQUEST_LIMIT_MS = 30_000;
const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 5 * 60_000;

/**
 * Connects a workflow's trigger to a service that sends its messages here. It tries again until that works:
 * when the server has just started, for example, Viber can't reach it yet.
 */
export class WebhookConnection {
  /** Whether the service has sent anything for the trigger. */
  received = false;
  #status: ListenerStatus = { state: "connecting" };
  readonly #stopped = new AbortController();

  constructor(
    service: WebhookService,
    trigger: MessageTrigger,
  ) {
    void this.#connect(service, trigger);
  }

  get status(): ListenerStatus {
    return this.#status;
  }

  stop() {
    this.#stopped.abort();
  }

  async #connect(
    service: WebhookService,
    trigger: MessageTrigger,
  ) {
    const stopped = this.#stopped.signal;
    let retryMs = FIRST_RETRY_MS;

    while (!stopped.aborted) {
      try {
        const signal = AbortSignal.any([stopped, AbortSignal.timeout(REQUEST_LIMIT_MS)]);

        this.#status = { state: "listening", bot: await service.connect(trigger, signal) };

        return;
      } catch (error) {
        if (stopped.aborted) {
          return;
        }

        this.#fail(hideSecrets((error as Error).message));
        await sleep(retryMs, stopped).catch(() => {});
        retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
      }
    }
  }

  #fail(error: string) {
    // Said once, not at every try.
    if (error !== this.#status.error) {
      console.error(`Connecting a message trigger failed: ${error}`);
    }

    this.#status = { state: "failed", error };
  }
}
