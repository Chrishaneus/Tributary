/** Explains why a node's output was cut, from its run metadata, or returns null if it wasn't. */
export function truncationNote(meta: Record<string, unknown> | undefined): string | null {
  if (!meta?.truncated) {
    return null;
  }

  if (typeof meta.keptChars === "number") {
    if (typeof meta.receivedChars !== "number") {
      return `The response was cut to its first ${meta.keptChars.toLocaleString("en")} characters.`;
    }

    return `The response was cut to its first ${meta.keptChars.toLocaleString("en")} of ${meta.receivedChars.toLocaleString("en")} characters.`;
  }

  return "Claude's reply was cut off at the node's max tokens. Raise Max tokens to get the rest.";
}
