/** A service's reply, read whole. */
export interface Reply<T extends object = Record<string, unknown>> {
  text: string;
  /** The reply's fields; none when it isn't a JSON object, which failed replies often aren't. */
  data: Partial<T>;
}
