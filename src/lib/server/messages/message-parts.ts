/** A longer result is cut: a chat is no place for it, and the services limit how fast a bot may write. */
const MAX_PARTS = 5;

/** A text in pieces a message can hold, split at line ends where that leaves no short pieces. */
export function inMessages(
  text: string,
  limit: number,
): string[] {
  const parts: string[] = [];
  let rest = text.trim();

  while (rest.length > limit && parts.length < MAX_PARTS - 1) {
    const lineEnd = rest.lastIndexOf("\n", limit);
    let end = lineEnd > limit / 2 ? lineEnd : limit;
    // Not between the two halves of an emoji.
    if (/[\uD800-\uDBFF]/.test(rest[end - 1])) {
      end--;
    }

    parts.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }

  if (rest.length > limit) {
    rest = `${rest.slice(0, limit - 2).trimEnd()} …`;
  }

  return rest ? [...parts, rest] : parts;
}
