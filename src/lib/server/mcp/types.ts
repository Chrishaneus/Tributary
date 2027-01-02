import type { RunRecord, Workflow } from "#lib/common/types";
import type { RunSummary } from "#lib/server/engine/types.ts";
import type { NetworkPolicy } from "#lib/server/security";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

export interface StdioServer {
  type: "stdio";
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
}

/** An OAuth app registered by hand with the server's sign-in service. */
export interface OAuthApp {
  clientId: string;
  /** May use {{secret.NAME}}. */
  clientSecret?: string;
  /** Space-separated scopes to ask for, instead of the ones the server suggests. */
  scope?: string;
}

export interface HttpServer {
  type: "http";
  url: string;
  headers: Record<string, string>;
  oauth?: OAuthApp;
}

export type McpServerConfig = StdioServer | HttpServer;

/** A tool as a server describes it. */
export interface McpTool {
  name: string;
  description?: string;
  inputSchema: {
    type: "object";
    properties?: Record<string, unknown>;
    required?: string[];
    [k: string]: unknown;
  };
}

/** A resource a server offers, or a URI template for a family of them. */
export interface McpResource {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  /** The uri is a URI template, such as file:///{path}, to fill in. */
  template?: boolean;
}

/** A prompt a server offers, with the arguments it takes. */
export interface McpPrompt {
  name: string;
  title?: string;
  description?: string;
  arguments: {
    name: string;
    description?: string;
    required?: boolean;
  }[];
}

export interface McpServerDependencies {
  listWorkflows: () => Promise<Workflow[]>;
  run: (workflow: Workflow, input: string, signal: AbortSignal) => Promise<RunSummary>;
  /** The workflow's newest run in history, if any. */
  lastRun: (workflowId: string) => Promise<RunRecord | null>;
  /**
   * Building workflows: the format's instructions, and checking and saving a workflow an MCP client's
   * model wrote. Without them, the server offers only the saved workflows.
   */
  builder?: {
    format: () => string;
    create: (raw: unknown) => Promise<
      | {
          ok: true;
          workflow: Workflow;
        }
      | {
          ok: false;
          problems: string[];
        }
    >;
  };
}

export interface McpConnection {
  key: string;
  client: Promise<Client>;
  /** The server's tools, once listed. */
  tools?: Promise<McpTool[]>;
}

export interface McpCallOptions {
  signal: AbortSignal;
  policy: NetworkPolicy;
  timeoutMs?: number;
}

export type JsonObject = Record<string, unknown>;

/** What's kept for one server's sign-in. */
export interface McpSignIn {
  /** The server address it's for; a sign-in for another address doesn't count. */
  url: string;
  redirectUrl: string;
  /** The client ID from the server's settings it was made with; none when the app registered itself. */
  clientId?: string;
  /** A registered client, or for a client ID from the settings only its ID and issuer (never its secret). */
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  codeVerifier?: string;
  /** The state of a sign-in that's under way, and when it started. */
  state?: string;
  startedAt?: number;
}

/** What a sign-in is for: a server's address and the client ID from its settings, if any. */
export type McpSignInTarget = Pick<HttpServer, "url"> & { oauth?: { clientId: string } };

export type JsonRpcId = string | number;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}
