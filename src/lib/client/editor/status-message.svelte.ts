/** How long a message stays. */
const SHOWN_MS = 3000;

/** The short message in the top bar, such as "Saved". */
export class StatusMessage {
  text = $state("");

  /** Shows a message for a moment. A field, so it can be passed on as a function. */
  readonly show = (text: string) => {
    this.text = text;
    setTimeout(() => {
      if (this.text === text) {
        this.text = "";
      }
    }, SHOWN_MS);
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
      this.show(`Couldn't copy ${what}: ${(error as Error).message}`);
    }
  };
}
