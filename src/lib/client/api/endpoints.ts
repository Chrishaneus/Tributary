import {
  readNdjson,
  request,
  send,
  sendOnly,
} from "#lib/client/api/request.ts";
import type {
  McpServerInfo,
  McpToolInfo,
  McpResourceInfo,
  McpPromptInfo,
  AppSettingsAnswer,
  SecretsAnswer,
  StreamedAnswer,
} from "#lib/client/api/types.ts";
import type {
  ProviderConfig,
  ProvidersFile,
  ProviderSummary,
} from "#lib/common/providers";
import type {
  MessageTriggerStatus,
  AccountProvider,
  AccountSummary,
  ProviderStatus,
  RepositoryCheck,
  RepositorySettings,
  McpServerSettings,
  GenerateEvent,
  GenerateRequest,
  GenerateResult,
  PendingApproval,
  RunEvent,
  RunRecord,
  RunSummary,
  Workflow,
  AppSettingName,
} from "#lib/common/types";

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
  const response = await request("POST", url, {
    body,
    accept: "application/x-ndjson",
    signal,
  });
  for await (const event of readNdjson<StreamedAnswer<T>>(response)) {
    if (event.type === "result") {
      return event.result;
    }

    if (event.type === "error") {
      throw new Error(event.message);
    }

    onEvent(event);
  }

  throw new Error("The connection closed before the model finished.");
}

export const api = {
  /** Sends a fixed test message with a messaging node's settings. */
  sendTestMessage: (
    kind: string,
    config: unknown,
  ) =>
    send<{ message: string }>("POST", "/api/test-message", {
      kind,
      config,
    }),
  listMcpServers: () =>
    send<{
      file: string;
      servers: McpServerInfo[];
      serving: boolean;
      error?: string;
    }>("GET", "/api/mcp"),
  listMcpTools: (server: string) => send<McpToolInfo[]>("GET", `/api/mcp/${encodeURIComponent(server)}/tools`),
  getMcpServerSettings: () =>
    send<{
      file: string;
      canEdit: boolean;
      serving: boolean;
      servers: McpServerSettings[];
      error?: string;
    }>("GET", "/api/mcp-servers"),
  /** Adds a server, or changes the one called previousName. */
  saveMcpServer: (
    server: McpServerSettings,
    previousName?: string,
  ) =>
    send<McpServerSettings>(
      previousName === undefined ? "POST" : "PUT",
      previousName === undefined ? "/api/mcp-servers" : `/api/mcp-servers/${encodeURIComponent(previousName)}`,
      server,
    ),
  removeMcpServer: (name: string) => sendOnly("DELETE", `/api/mcp-servers/${encodeURIComponent(name)}`),
  /** Tests settings before they're saved; hidden values come from the saved server previousName. */
  testMcpServerDraft: (
    server: McpServerSettings,
    previousName?: string,
  ) =>
    send<{
      tools: {
        name: string;
        description?: string;
      }[];
    }>("POST", "/api/mcp-test", {
      server,
      previousName,
    }),
  /** Starts an OAuth sign-in: the sign-in page to open, or signedIn when the stored tokens still work. */
  signInMcpServer: (name: string) =>
    send<{
      authorizationUrl?: string;
      signedIn?: boolean;
    }>("POST", `/api/mcp-servers/${encodeURIComponent(name)}/sign-in`),
  signOutMcpServer: (name: string) => sendOnly("DELETE", `/api/mcp-servers/${encodeURIComponent(name)}/sign-in`),
  /** Connects to a saved server afresh and lists its tools. */
  testMcpServer: (name: string) =>
    send<{
      tools: {
        name: string;
        description?: string;
      }[];
    }>("POST", `/api/mcp-servers/${encodeURIComponent(name)}/test`),
  listMcpResources: (server: string) =>
    send<McpResourceInfo[]>("GET", `/api/mcp/${encodeURIComponent(server)}/resources`),
  listMcpPrompts: (server: string) => send<McpPromptInfo[]>("GET", `/api/mcp/${encodeURIComponent(server)}/prompts`),
  listWorkflows: () => send<Workflow[]>("GET", "/api/workflows"),
  saveWorkflow: (workflow: Workflow) =>
    send<Workflow>("PUT", `/api/workflows/${encodeURIComponent(workflow.id)}`, workflow),
  setWebhook: (
    id: string,
    enabled: boolean,
  ) =>
    send<{
      webhook: { token: string } | null;
      updatedAt?: string;
    }>("POST", `/api/workflows/${encodeURIComponent(id)}/webhook`, { enabled }),
  /** How a saved workflow's message trigger is doing. */
  messageTriggerStatus: (id: string) =>
    send<MessageTriggerStatus>("GET", `/api/workflows/${encodeURIComponent(id)}/messages`),
  listRuns: (id: string) => send<RunSummary[]>("GET", `/api/workflows/${encodeURIComponent(id)}/runs`),
  getRun: (
    id: string,
    runId: string,
  ) => send<RunRecord>("GET", `/api/workflows/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}`),
  importWorkflow: (raw: unknown) => send<Workflow>("POST", "/api/import", raw),
  listApprovals: () => send<PendingApproval[]>("GET", "/api/approvals"),
  decideApproval: (
    id: string,
    approved: boolean,
    note = "",
  ) =>
    send<{ ok: true }>("POST", `/api/approvals/${encodeURIComponent(id)}`, {
      approved,
      note,
    }),
  deleteWorkflow: (id: string) => sendOnly("DELETE", `/api/workflows/${encodeURIComponent(id)}`),
  /** The repositories set up for Local repository nodes, and whether this page may change them. */
  listRepositories: () =>
    send<{
      file: string;
      canEdit: boolean;
      repositories: RepositorySettings[];
      error?: string;
    }>("GET", "/api/repositories"),
  saveRepositories: (repositories: RepositorySettings[]) =>
    send<{ repositories: RepositorySettings[] }>("PUT", "/api/repositories", { repositories }),
  /** Tries a repository's settings, saved or not, and suggests commands for it. */
  checkRepository: (repository: RepositorySettings) =>
    send<RepositoryCheck>("POST", "/api/repositories/check", { repository }),
  /** Connected social accounts (never their tokens), and which networks have an app set up. */
  listAccounts: () =>
    send<{
      accounts: AccountSummary[];
      providers: ProviderStatus[];
    }>("GET", "/api/accounts"),
  /** Starts connecting an account: the network's sign-in page to open. */
  connectAccount: (
    provider: AccountProvider,
    withOptional = false,
  ) => send<{ url: string }>("POST", `/api/accounts/${provider}/connect${withOptional ? "?with=optional" : ""}`),
  disconnectAccount: (key: string) => send<{ ok: boolean }>("DELETE", `/api/accounts/${encodeURIComponent(key)}`),
  /** The app's own settings, and whether this page may change them. */
  getAppSettings: () => send<AppSettingsAnswer>("GET", "/api/settings"),
  saveAppSettings: (changes: Partial<Record<AppSettingName, string>>) =>
    send<AppSettingsAnswer>("PUT", "/api/settings", changes),
  /** Which secrets are set, never their values. */
  listSecrets: () => send<SecretsAnswer>("GET", "/api/secrets"),
  /** Saves a secret in the app. `variable` is such as SECRET_GITHUB_TOKEN. */
  saveSecret: (
    variable: string,
    value: string,
  ) => send<SecretsAnswer>("PUT", `/api/secrets/${encodeURIComponent(variable)}`, { value }),
  deleteSecret: (variable: string) => send<SecretsAnswer>("DELETE", `/api/secrets/${encodeURIComponent(variable)}`),
  /** Replaces the providers set up and the default; answers with the providers as the browser sees them. */
  saveProviders: (file: ProvidersFile) =>
    send<{
      default: string;
      resolvedDefault: string;
      providers: ProviderSummary[];
    }>("PUT", "/api/providers", file),
  /** Tries a provider's settings, saved or not. */
  testProvider: (provider: ProviderConfig) => send<{ message: string }>("POST", "/api/providers/test", { provider }),
  /**
   * Generates a workflow (or a change to `current`) from a description, or the model's questions, passing
   * on its progress as it happens.
   */
  generateWorkflow: (
    body: GenerateRequest,
    signal?: AbortSignal,
    onEvent: (event: GenerateEvent) => void = () => {},
  ) =>
    streamedPost<GenerateResult>({
      url: "/api/generate",
      body,
      signal,
      onEvent,
    }),
  /** A plain-language summary of a workflow, passed on as it's written. */
  explainWorkflow: (
    body: {
      workflow: Workflow;
      provider: string;
      model: string;
    },
    signal?: AbortSignal,
    onEvent: (event: GenerateEvent) => void = () => {},
  ) =>
    streamedPost<{ text: string }>({
      url: "/api/generate/explain",
      body,
      signal,
      onEvent,
    }),
  /** Instructions for writing a workflow, to paste into any LLM chat. */
  workflowFormat: async () => (await request("GET", "/api/workflow-format")).text(),
  /** A provider's embedding models, for the Embeddings node. */
  embeddingModels: (provider: string) =>
    send<{ models: string[] }>("GET", `/api/models/embeddings?provider=${encodeURIComponent(provider)}`),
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
  const response = await request("POST", "/api/run", {
    body: { workflow, input },
    signal,
  });
  for await (const event of readNdjson<RunEvent>(response)) {
    onEvent(event);
  }
}
