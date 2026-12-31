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
