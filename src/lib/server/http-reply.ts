/** A service's reply, read whole. */
export interface Reply<T extends object = Record<string, unknown>> {
  text: string;
  /** The reply's fields; none when it isn't a JSON object, which failed replies often aren't. */
  data: Partial<T>;
}

/** The fields of a JSON object, or none when `text` isn't one. */
export function jsonFields<T extends object = Record<string, unknown>>(text: string): Partial<T> {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? (parsed as Partial<T>) : {};
  } catch {
    return {};
  }
}

/** Reads a reply to its end, as text and as JSON fields. */
export async function readReply<T extends object = Record<string, unknown>>(response: Response): Promise<Reply<T>> {
  const text = await response.text();
  return { text, data: jsonFields<T>(text) };
}

/** `text` with a token or password replaced, since a service may quote the request back. */
export const hideValue = (
  text: string,
  value: string,
  shownAs = "[the token]",
) => (value ? text.replaceAll(value, () => shownAs) : text);

/**
 * Why a request failed, in the service's own words: the message in the places services put it, or else the
 * start of the reply.
 */
export function errorDetail(
  {
    text,
    data,
  }: Reply<object>,
  maxLength = 200,
): string {
  const { error, error_description, detail, message } = data as Record<string, unknown>;
  const nested = typeof error === "object" && error !== null ? (error as { message?: unknown }).message : error;
  const given = [error_description, nested, detail, message].find(
    (candidate) => typeof candidate === "string" && candidate !== "",
  );

  return (given as string | undefined) ?? text.slice(0, maxLength);
}
