/**
 * The MCP tool name for a workflow name: lowercase letters, digits and _, at most 64 characters. When two
 * offered workflows get the same name, the later one (by name, then id) gets _2, _3….
 */
export function mcpToolName(workflowName: string): string {
  return (
    workflowName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 64) || "workflow"
  );
}

/** The client ID (and secret, and scopes to ask for) of an OAuth app registered with a server. */
export interface McpOAuthApp {
  clientId: string;
  clientSecret?: string;
  scope?: string;
}

/** An MCP server's settings, as the settings page shows and sends them. */
export type McpServerSettings =
  | {
      name: string;
      type: "stdio";
      command: string;
      args: string[];
      env: Record<string, string>;
      cwd?: string;
    }
  | {
      name: string;
      type: "http";
      url: string;
      headers: Record<string, string>;
      /** An OAuth app registered by hand, for servers that don't let apps register themselves. */
      oauth?: McpOAuthApp;
      /** Has an OAuth sign-in (only in what the server sends; ignored when saving). */
      signedIn?: boolean;
    };

/**
 * Stands in for a header or env value the settings page isn't shown (it may be a password or a key).
 * Sending it back keeps the value in the file.
 */
export const HIDDEN_VALUE = "••••••••";

/** Server names: also the first part of their tools' names in an Agent node. */
export const MCP_SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/;
