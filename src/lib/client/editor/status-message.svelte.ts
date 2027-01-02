import type { MessageKind } from "#lib/client/editor/types.ts";

/** How long a message stays. An error stays until it's dismissed or another message takes its place. */
const SHOWN_MS = 3000;

/** The short message over the bottom of the page, such as "Saved". */
export class StatusMessage {
  text = $state("");
  kind = $state<MessageKind>("info");
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Shows a message. A field, so it can be passed on as a function. */
  readonly show = (
    text: string,
    kind: MessageKind = "info",
  ) => {
    clearTimeout(this.#timer);
    this.text = text;
    this.kind = kind;

    if (kind === "info") {
      this.#timer = setTimeout(this.dismiss, SHOWN_MS);
    }
  };

  readonly showError = (text: string) => this.show(text, "error");

  readonly dismiss = () => {
    clearTimeout(this.#timer);
    this.text = "";
  };

  /** Copies text and says what was copied. */
  readonly copyText = async (
    text: string,
    what: string,
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      this.show(`Copied ${what}`);
    } catch (error) {
      // The browser can refuse the clipboard, such as on a page that isn't https or localhost.
      this.showError(`Couldn't copy ${what}: ${(error as Error).message}`);
    }
  };
}
