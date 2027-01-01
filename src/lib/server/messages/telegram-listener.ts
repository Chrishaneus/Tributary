import type { IncomingMessage, ListenerStatus } from "#lib/server/messages/types.ts";
import { botCall, chatName, TelegramError } from "#lib/server/nodes/messaging/telegram-bot.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { hideSecrets, networkPolicy } from "#lib/server/security";

/** How long Telegram holds a request open until a message arrives. */
const LONG_POLL_SECONDS = 50;
/** When to give up on a request that gets no answer, such as after the computer slept. */
const REQUEST_LIMIT_MS = (LONG_POLL_SECONDS + 20) * 1000;
const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 5 * 60_000;

/** The parts of a Bot API Update this reads. */
interface Update {
  update_id: number;
  message?: {
    message_id: number;
    chat: Record<string, unknown>;
    from?: Record<string, unknown>;
    text?: string;
    caption?: string;
  };
}

/**
 * Listens to one bot's messages by asking Telegram for them, which needs no public address. Telegram gives
 * each message to one listener only, so workflows that use the same bot share one. Messages sent before it
 * started are passed over, like schedules that were missed while the server was off.
 */
export class TelegramListener {
  #status: ListenerStatus = { state: "connecting" };
  readonly #token: string;
  readonly #onMessage: (message: IncomingMessage) => void;
  readonly #stopped = new AbortController();
  /** The first update to get next; asking for it marks the ones before it as read. */
  #offset: number | undefined;

  constructor(
    token: string,
    onMessage: (message: IncomingMessage) => void,
  ) {
    this.#token = token;
    this.#onMessage = onMessage;
    void this.#listen();
  }

  get status(): ListenerStatus {
    return this.#status;
  }

  stop() {
    this.#stopped.abort();
  }

  async #listen() {
    let retryMs = FIRST_RETRY_MS;

    while (!this.#stopped.signal.aborted) {
      try {
        await this.#receive();
        retryMs = FIRST_RETRY_MS;
      } catch (error) {
        if (this.#stopped.signal.aborted) {
          return;
        }

        this.#fail(error as Error);
        const asked = error instanceof TelegramError ? (error.retryAfterSeconds ?? 0) * 1000 : 0;

        await sleep(Math.max(retryMs, asked), this.#stopped.signal).catch(() => {});
        retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
      }
    }
  }

  /** Waits for messages once, and passes them on. */
  async #receive() {
    if (!this.#status.bot) {
      const bot = (await this.#call("getMe", {})) as Record<string, unknown>;
      this.#status = { ...this.#status, bot: chatName(bot) };
    }

    if (this.#offset === undefined) {
      // -1 gives the newest message only, and forgets the earlier ones.
      const [newest] = await this.#updates({
        offset: -1,
        timeout: 0,
      });
      this.#offset = newest ? newest.update_id + 1 : 0;
    } else {
      // After a failure it asks without waiting, to know at once whether it works again.
      const timeout = this.#status.state === "listening" ? LONG_POLL_SECONDS : 0;
      for (const update of await this.#updates({
        offset: this.#offset,
        timeout,
      })) {
        this.#offset = update.update_id + 1;
        this.#pass(update);
      }
    }

    this.#status = { state: "listening", bot: this.#status.bot };
  }

  #pass({ message }: Update) {
    if (!message) {
      return;
    }

    this.#onMessage({
      chat: String(message.chat.id),
      id: String(message.message_id),
      from: chatName(message.from) ?? "",
      text: (message.text ?? message.caption ?? "").trim(),
      chatName: chatName(message.chat) ?? "",
    });
  }

  #updates(params: { offset: number; timeout: number }): Promise<Update[]> {
    return this.#call("getUpdates", {
      ...params,
      allowed_updates: ["message"],
    }) as Promise<Update[]>;
  }

  #call(
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    return botCall({
      token: this.#token,
      method,
      params,
      policy: networkPolicy(),
      signal: AbortSignal.any([this.#stopped.signal, AbortSignal.timeout(REQUEST_LIMIT_MS)]),
      what: "Listening for messages",
    });
  }

  #fail(failure: Error) {
    const error = hideSecrets(failure.message);
    // Said once, not at every try.
    if (error !== this.#status.error) {
      console.error(`Telegram bot ${this.#status.bot ?? "(not connected yet)"}: ${error}`);
    }

    this.#status = { state: "failed", bot: this.#status.bot, error };
  }
}
