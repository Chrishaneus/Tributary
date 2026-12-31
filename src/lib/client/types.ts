import type { Workflow } from "#lib/common/types.ts";

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
  /** More to show when the entry is opened, such as a tool call's arguments and result. */
  details?: string;
}

export type WorkflowMeta = Omit<Workflow, "nodes" | "edges" | "updatedAt">;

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
