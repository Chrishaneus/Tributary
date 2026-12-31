import type { AccountProvider, AccountSummary, ProviderStatus } from "#lib/common/accounts.ts";
import type { ProviderConfig, ProvidersFile, ProviderSummary } from "#lib/common/providers.ts";
import type { McpServerSettings } from "#lib/common/mcp.ts";
import type { PendingApproval, RunEvent, RunRecord, RunSummary, Workflow } from "#lib/common/types.ts";

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message ?? `${response.status} ${response.statusText}`);
  }
  return response.json() as Promise<T>;
}

/** What the generator is doing: a status line, or the model's text as it arrives. */
export type GenerateEvent =
  | {
      type: "status";
      text: string;
    }
  | {
      type: "text";
      text: string;
    };

/**
 * Posts JSON to a route that streams newline-delimited events, passing them on, and returns the final
 * result; throws with the route's error.
 */
async function streamedPost<T>({
  url,
  body,
  signal,
  onEvent,
}: {
  url: string;
  body: unknown;
  signal?: AbortSignal;
  onEvent: (event: GenerateEvent) => void;
}): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) return json<T>(response);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += value;

    let newline: number;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;

      const event = JSON.parse(line) as
        | GenerateEvent
        | {
            type: "result";
            result: T;
          }
        | {
            type: "error";
            message: string;
          };
      if (event.type === "result") return event.result;
      if (event.type === "error") throw new Error(event.message);

      onEvent(event);
    }

    if (done) throw new Error("The connection closed before the model finished.");
  }
}

export interface GenerateBody {
  description: string;
  provider: string;
  model: string;
  current?: Workflow;
  answers?: {
    question: string;
    answer: string;
  }[];
  /** Short instructions, for models with a small context. */
  compact?: boolean;
}

export interface ReviewNote {
  node: string;
  label: string;
  note: string;
}

export type GenerateResult =
  | {
      kind: "questions";
      questions: string[];
    }
  | {
      kind: "workflow";
      workflow: Omit<Workflow, "id">;
      summary: string;
      review: ReviewNote[];
      problems: string[];
      missingSecrets: string[];
      attempts: number;
    };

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

export const api = {
  /** Sends a fixed test message with a Slack, Discord, Teams or Email node's settings. */
  sendTestMessage: (kind: string, config: unknown) =>
    fetch("/api/test-message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, config }),
    }).then((r) => json<{ message: string }>(r)),
  listMcpServers: () =>
    fetch("/api/mcp").then((r) =>
      json<{
        file: string;
        servers: McpServerInfo[];
        serving: boolean;
        error?: string;
      }>(r),
    ),
  listMcpTools: (server: string) =>
    fetch(`/api/mcp/${encodeURIComponent(server)}/tools`).then((r) => json<McpToolInfo[]>(r)),
  getMcpServerSettings: () =>
    fetch("/api/mcp-servers").then((r) =>
      json<{
        file: string;
        canEdit: boolean;
        serving: boolean;
        servers: McpServerSettings[];
        error?: string;
      }>(r),
    ),
  /** Adds a server, or changes the one called previousName. */
  saveMcpServer: (server: McpServerSettings, previousName?: string) =>
    fetch(previousName === undefined ? "/api/mcp-servers" : `/api/mcp-servers/${encodeURIComponent(previousName)}`, {
      method: previousName === undefined ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(server),
    }).then((r) => json<McpServerSettings>(r)),
  removeMcpServer: (name: string) =>
    fetch(`/api/mcp-servers/${encodeURIComponent(name)}`, { method: "DELETE" }).then(async (r) => {
      if (!r.ok) await json(r);
    }),
  /** Tests settings before they're saved; hidden values come from the saved server previousName. */
  testMcpServerDraft: (server: McpServerSettings, previousName?: string) =>
    fetch("/api/mcp-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ server, previousName }),
    }).then((r) =>
      json<{
        tools: {
          name: string;
          description?: string;
        }[];
      }>(r),
    ),
  /** Starts an OAuth sign-in: the sign-in page to open, or signedIn when the stored tokens still work. */
  signInMcpServer: (name: string) =>
    fetch(`/api/mcp-servers/${encodeURIComponent(name)}/sign-in`, { method: "POST" }).then((r) =>
      json<{
        authorizationUrl?: string;
        signedIn?: boolean;
      }>(r),
    ),
  signOutMcpServer: (name: string) =>
    fetch(`/api/mcp-servers/${encodeURIComponent(name)}/sign-in`, { method: "DELETE" }).then(async (r) => {
      if (!r.ok) await json(r);
    }),
  /** Connects to a saved server afresh and lists its tools. */
  testMcpServer: (name: string) =>
    fetch(`/api/mcp-servers/${encodeURIComponent(name)}/test`, { method: "POST" }).then((r) =>
      json<{
        tools: {
          name: string;
          description?: string;
        }[];
      }>(r),
    ),
  listMcpResources: (server: string) =>
    fetch(`/api/mcp/${encodeURIComponent(server)}/resources`).then((r) => json<McpResourceInfo[]>(r)),
  listMcpPrompts: (server: string) =>
    fetch(`/api/mcp/${encodeURIComponent(server)}/prompts`).then((r) => json<McpPromptInfo[]>(r)),
  listWorkflows: () => fetch("/api/workflows").then((r) => json<Workflow[]>(r)),
  saveWorkflow: (workflow: Workflow) =>
    fetch(`/api/workflows/${encodeURIComponent(workflow.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(workflow),
    }).then((r) => json<Workflow>(r)),
  setWebhook: (id: string, enabled: boolean) =>
    fetch(`/api/workflows/${encodeURIComponent(id)}/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }).then((r) =>
      json<{
        webhook: { token: string } | null;
        updatedAt?: string;
      }>(r),
    ),
  listRuns: (id: string) => fetch(`/api/workflows/${encodeURIComponent(id)}/runs`).then((r) => json<RunSummary[]>(r)),
  getRun: (id: string, runId: string) =>
    fetch(`/api/workflows/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}`).then((r) => json<RunRecord>(r)),
  importWorkflow: (raw: unknown) =>
    fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(raw),
    }).then((r) => json<Workflow>(r)),
  listApprovals: () => fetch("/api/approvals").then((r) => json<PendingApproval[]>(r)),
  decideApproval: (id: string, approved: boolean, note = "") =>
    fetch(`/api/approvals/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved, note }),
    }).then((r) => json<{ ok: true }>(r)),
  deleteWorkflow: async (id: string) => {
    const response = await fetch(`/api/workflows/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      throw new Error(body.message ?? `${response.status} ${response.statusText}`);
    }
  },
  /** Connected social accounts (never their tokens), and which networks have an app set up. */
  listAccounts: () =>
    fetch("/api/accounts").then((r) =>
      json<{
        accounts: AccountSummary[];
        providers: ProviderStatus[];
      }>(r),
    ),
  /** Starts connecting an account: the network's sign-in page to open. */
  connectAccount: (provider: AccountProvider, withOptional = false) =>
    fetch(`/api/accounts/${provider}/connect${withOptional ? "?with=optional" : ""}`, { method: "POST" }).then((r) =>
      json<{ url: string }>(r),
    ),
  disconnectAccount: (key: string) =>
    fetch(`/api/accounts/${encodeURIComponent(key)}`, { method: "DELETE" }).then((r) => json<{ ok: boolean }>(r)),
  /** Replaces the providers set up and the default; answers with the providers as the browser sees them. */
  saveProviders: (file: ProvidersFile) =>
    fetch("/api/providers", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(file),
    }).then((r) =>
      json<{
        default: string;
        resolvedDefault: string;
        providers: ProviderSummary[];
      }>(r),
    ),
  /** Tries a provider's settings, saved or not. */
  testProvider: (provider: ProviderConfig) =>
    fetch("/api/providers/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider }),
    }).then((r) => json<{ message: string }>(r)),
  /**
   * Generates a workflow (or a change to `current`) from a description, or the model's questions, passing
   * on its progress as it happens.
   */
  generateWorkflow: (body: GenerateBody, signal?: AbortSignal, onEvent: (e: GenerateEvent) => void = () => {}) =>
    streamedPost<GenerateResult>({ url: "/api/generate", body, signal, onEvent }),
  /** A plain-language summary of a workflow, passed on as it's written. */
  explainWorkflow: (
    body: {
      workflow: Workflow;
      provider: string;
      model: string;
    },
    signal?: AbortSignal,
    onEvent: (e: GenerateEvent) => void = () => {},
  ) => streamedPost<{ text: string }>({ url: "/api/generate/explain", body, signal, onEvent }),
  /** Instructions for writing a workflow, to paste into any LLM chat. */
  workflowFormat: () =>
    fetch("/api/workflow-format").then(async (r) => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return r.text();
    }),
  /** A provider's embedding models, for the Embeddings node. */
  embeddingModels: (provider: string) =>
    fetch(`/api/models/embeddings?provider=${encodeURIComponent(provider)}`).then((r) => json<{ models: string[] }>(r)),
};

/** Starts a run and calls `onEvent` for each streamed event until the run ends. */
export async function runWorkflow({
  workflow,
  input,
  onEvent,
  signal,
}: {
  workflow: Workflow;
  input: string;
  onEvent: (event: RunEvent) => void;
  signal: AbortSignal;
}): Promise<void> {
  const response = await fetch("/api/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workflow, input }),
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`Run failed to start: ${response.status} ${response.statusText}`);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += value;
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as RunEvent);
    }
  }
}
