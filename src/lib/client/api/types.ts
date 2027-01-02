import type {
  AppSettings,
  GenerateEvent,
  SecretSummary,
} from "#lib/common/types";

/** An MCP server from the MCP servers file. */
export interface McpServerInfo {
  name: string;
  type: "stdio" | "http";
}

/** A tool an MCP server offers. */
export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: {
    type: "object";
    properties?: Record<
      string,
      {
        type?: string;
        description?: string;
      }
    >;
    required?: string[];
  };
}

/** A resource an MCP server offers, or a URI template (template: true). */
export interface McpResourceInfo {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  template?: boolean;
}

/** A prompt an MCP server offers. */
export interface McpPromptInfo {
  name: string;
  title?: string;
  description?: string;
  arguments: {
    name: string;
    description?: string;
    required?: boolean;
  }[];
}

export type StreamedAnswer<T> =
  | GenerateEvent
  | {
      type: "result";
      result: T;
    }
  | {
      type: "error";
      message: string;
    };

/** The secrets that are set, and whether this page may change them. */
export interface SecretsAnswer {
  file: string;
  /** With the system's keychain, in the desktop app. */
  isEncrypted: boolean;
  canEdit: boolean;
  secrets: SecretSummary[];
}

export interface AppSettingsAnswer {
  canEdit: boolean;
  settings: AppSettings;
}
