export interface McpServerForm {
  name: string;
  type: "stdio" | "http";
  command: string;
  /** One argument per line. */
  args: string;
  /** NAME=value, one per line. */
  env: string;
  cwd: string;
  url: string;
  /** Name: value, one per line. */
  headers: string;
  /** An OAuth app registered by hand: all empty when the server registers apps itself. */
  clientId: string;
  clientSecret: string;
  scope: string;
}
