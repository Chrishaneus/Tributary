export interface SentCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  /** The body parsed as JSON, or as a form. */
  json?: Record<string, unknown>;
  form?: Record<string, string>;
}
