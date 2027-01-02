// Connects to the configured MCP servers, lists their tools and calls them. One connection per server is
// kept open and reused; it's replaced when the server's settings change or the connection fails.
import { loadServers } from "#lib/server/mcp/config.ts";
import { sharingRenewals, signInFor } from "#lib/server/mcp/oauth.ts";
import type {
  McpTool,
  McpResource,
  McpPrompt,
  McpServerConfig,
  McpConnection,
  McpCallOptions,
} from "#lib/server/mcp/types.ts";
import {
  guardedFetch,
  type NetworkPolicy,
  fillSecrets,
} from "#lib/server/security";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const CONNECT_TIMEOUT_MS = 30_000;
/** How long one tool call may take, unless the node says otherwise. */
export const CALL_TIMEOUT_MS = 120_000;

const fillAll = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fillSecrets(value)]));

/** The server's settings with their secrets filled in, to notice when one of them changes; a missing one stays as it is. */
function filledSettings(server: McpServerConfig): string {
  try {
    return JSON.stringify(fillAll(server.type === "stdio" ? server.env : server.headers));
  } catch {
    return "";
  }
}

/** A request's body as text. OAuth token requests send a form. */
function bodyText(body: RequestInit["body"]): string | undefined {
  if (typeof body === "string") {
    return body;
  }

  return body instanceof URLSearchParams ? body.toString() : undefined;
}

/** fetch for remote servers, under the same network rules as HTTP nodes. */
export function policedFetch(policy: NetworkPolicy) {
  return async (
    url: string | URL,
    init?: RequestInit,
  ): Promise<Response> =>
    guardedFetch(
      String(url),
      {
        method: init?.method ?? "GET",
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: bodyText(init?.body),
        signal: init?.signal ?? new AbortController().signal,
      },
      policy,
    );
}

/** The open connections, by server name. Kept on globalThis so a dev-server reload doesn't leave their programs running. */
const connections: Map<string, McpConnection> = ((
  globalThis as { __mcpConnections?: Map<string, McpConnection> }
).__mcpConnections ??= new Map());

/** How to reach a server: start its command, or call its address (with its OAuth sign-in, if it has one). */
async function transportFor(
  name: string,
  server: McpServerConfig,
  policy: NetworkPolicy,
) {
  const authProvider = server.type === "http" ? await signInFor(name, server) : undefined;
  return server.type === "stdio"
    ? new StdioClientTransport({
        command: server.command,
        args: server.args,
        env: { ...getDefaultEnvironment(), ...fillAll(server.env) },
        ...(server.cwd ? { cwd: server.cwd } : {}),
        // The server's own log lines aren't the app's business.
        stderr: "ignore",
      })
    : new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: { headers: fillAll(server.headers) },
        fetch: authProvider ? sharingRenewals(policedFetch(policy)) : policedFetch(policy),
        ...(authProvider ? { authProvider } : {}),
      });
}

const newClient = () =>
  new Client({
    name: "tributary",
    version: "1.0.0",
  });
/** How errors say that a server wants a sign-in. */
const NEEDS_SIGN_IN = /\b401\b|unauthorized|invalid_token/i;

function connectError(
  name: string,
  error: Error,
) {
  // A server that wants an OAuth sign-in answers 401.
  const hint =
    (error as { code?: unknown }).code === 401 || NEEDS_SIGN_IN.test(error.message)
      ? " If it needs a sign-in, use Sign in under Settings → MCP servers."
      : "";
  return new Error(`Couldn't connect to the MCP server "${name}": ${error.message}${hint}`);
}

/** Every page of a server's tools. */
async function allTools(client: Client): Promise<McpTool[]> {
  const tools: McpTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);

    tools.push(...(page.tools as McpTool[]));
    cursor = page.nextCursor;
  } while (cursor);

  return tools;
}

/**
 * Connects to a server that may not be saved yet, lists its tools and disconnects: the settings page's
 * Test, before saving.
 */
export async function probeServer(
  name: string,
  server: McpServerConfig,
  policy: NetworkPolicy,
): Promise<McpTool[]> {
  const client = newClient();
  try {
    const transport = await transportFor(name, server, policy);

    await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS }).catch((error: Error) => {
      throw connectError(name, error);
    });
    return await allTools(client);
  } finally {
    await client.close().catch(() => {});
  }
}

function connect(
  name: string,
  server: McpServerConfig,
  policy: NetworkPolicy,
): Promise<Client> {
  const client = newClient();
  // The same promise the connection keeps, so a closed connection can tell it's still the current one.
  const pending: Promise<Client> = transportFor(name, server, policy)
    .then((transport) => client.connect(transport, { timeout: CONNECT_TIMEOUT_MS }))
    .then(() => client)
    .catch(async (error: Error) => {
      // Changed settings may have made a newer one meanwhile, which stays.
      if (connections.get(name)?.client === pending) {
        connections.delete(name);
      }

      await client.close().catch(() => {});
      throw connectError(name, error);
    });

  client.onclose = () => {
    if (connections.get(name)?.client === pending) {
      connections.delete(name);
    }
  };

  return pending;
}

/** The open connection to a server, connecting first if needed. */
async function clientFor(
  name: string,
  policy: NetworkPolicy,
): Promise<Client> {
  return (await connectionFor(name, policy)).client;
}

async function connectionFor(
  name: string,
  policy: NetworkPolicy,
): Promise<McpConnection> {
  const servers = await loadServers();
  const server = servers[name];
  if (!server) {
    throw new Error(`There's no MCP server called "${name}". Add it to the MCP servers file, or pick another.`);
  }

  // Reconnect when the settings, a secret in them or the network rules changed.
  const key = JSON.stringify([server, policy, filledSettings(server)]);
  const open = connections.get(name);
  if (open?.key === key) {
    return open;
  }

  if (open) {
    void open.client.then((client) => client.close()).catch(() => {});
  }

  const connection: McpConnection = { key, client: connect(name, server, policy) };

  connections.set(name, connection);

  return connection;
}

/** The configured server names, and whether each is local (stdio) or remote (http). */
export async function listServers(): Promise<
  {
    name: string;
    type: McpServerConfig["type"];
  }[]
> {
  return Object.entries(await loadServers()).map(([name, server]) => ({ name, type: server.type }));
}

/** A server's tools (all pages), listed once per connection. */
export async function listTools(
  name: string,
  policy: NetworkPolicy,
): Promise<McpTool[]> {
  const connection = await connectionFor(name, policy);

  connection.tools ??= connection.client.then(allTools).catch((error) => {
    connection.tools = undefined;
    throw error;
  });

  return connection.tools;
}

/** Turns a tool result into text: structured content as JSON, otherwise the text parts joined. */
export function resultText(result: Record<string, unknown>): string {
  if (result.structuredContent !== undefined) {
    return JSON.stringify(result.structuredContent, null, 2);
  }

  // Servers on the oldest protocol version answer with toolResult.
  if (result.toolResult !== undefined) {
    return JSON.stringify(result.toolResult, null, 2);
  }

  const parts = Array.isArray(result.content) ? (result.content as Record<string, unknown>[]) : [];

  return parts
    .map((part) => {
      if (part.type === "text") {
        return String(part.text);
      }

      if (part.type === "resource" && typeof (part.resource as { text?: unknown })?.text === "string") {
        return (part.resource as { text: string }).text;
      }

      if (part.type === "resource_link") {
        return String(part.uri);
      }

      return `[${String(part.type)}${part.mimeType ? ` ${String(part.mimeType)}` : ""}]`;
    })
    .join("\n");
}

/** Calls a tool and returns its result as text. A result the server marks as an error throws. */
export async function callTool({
  server,
  tool,
  args,
  signal,
  policy,
  timeoutMs = CALL_TIMEOUT_MS,
}: McpCallOptions & {
  server: string;
  tool: string;
  args: Record<string, unknown>;
}): Promise<string> {
  const client = await clientFor(server, policy);
  const result = await client.callTool(
    {
      name: tool,
      arguments: args,
    },
    undefined,
    {
      signal,
      timeout: timeoutMs,
    },
  );
  const text = resultText(result);
  if (result.isError) {
    throw new Error(text || `The tool "${tool}" failed.`);
  }

  return text;
}

/** Every page of a paginated list. */
async function allPages<T>(
  page: (cursor?: string) => Promise<{
    items: T[];
    nextCursor?: string;
  }>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const next = await page(cursor);

    items.push(...next.items);
    cursor = next.nextCursor;
  } while (cursor);

  return items;
}

/** A server's resources and resource templates; none when the server doesn't offer resources. */
export async function listResources(
  name: string,
  policy: NetworkPolicy,
): Promise<McpResource[]> {
  const client = await clientFor(name, policy);
  if (!client.getServerCapabilities()?.resources) {
    return [];
  }

  const pick = (entry: Record<string, unknown>) => ({
    name: String(entry.name ?? ""),
    ...(typeof entry.title === "string" ? { title: entry.title } : {}),
    ...(typeof entry.description === "string" ? { description: entry.description } : {}),
    ...(typeof entry.mimeType === "string" ? { mimeType: entry.mimeType } : {}),
  });

  const resources = await allPages(async (cursor) => {
    const page = await client.listResources(cursor ? { cursor } : undefined);
    return {
      items: page.resources.map((resource) => ({ uri: resource.uri, ...pick(resource) })),
      nextCursor: page.nextCursor,
    };
  });

  // Older servers may not know templates.
  const templates = await allPages(async (cursor) => {
    const page = await client.listResourceTemplates(cursor ? { cursor } : undefined);
    return {
      items: page.resourceTemplates.map((template) => ({
        uri: template.uriTemplate,
        ...pick(template),
        template: true,
      })),
      nextCursor: page.nextCursor,
    };
  }).catch(() => []);

  return [...resources, ...templates];
}

/** A server's prompts; none when the server doesn't offer prompts. */
export async function listPrompts(
  name: string,
  policy: NetworkPolicy,
): Promise<McpPrompt[]> {
  const client = await clientFor(name, policy);
  if (!client.getServerCapabilities()?.prompts) {
    return [];
  }

  return allPages(async (cursor) => {
    const page = await client.listPrompts(cursor ? { cursor } : undefined);
    return {
      items: page.prompts.map((prompt) => ({
        name: prompt.name,
        ...(prompt.title ? { title: prompt.title } : {}),
        ...(prompt.description ? { description: prompt.description } : {}),
        arguments: (prompt.arguments ?? []).map((argument) => ({
          name: argument.name,
          ...(argument.description ? { description: argument.description } : {}),
          ...(argument.required ? { required: true } : {}),
        })),
      })),
      nextCursor: page.nextCursor,
    };
  });
}

/** Text for one piece of content: text as it is, anything else described in brackets. */
function contentText(part: Record<string, unknown>): string {
  if (typeof part.text === "string") {
    return part.text;
  }

  if (typeof part.blob === "string") {
    return `[binary${part.mimeType ? ` ${String(part.mimeType)}` : ""}, ${Math.floor((part.blob.length * 3) / 4)} bytes]`;
  }

  if (
    part.type === "resource" &&
    typeof part.resource === "object" &&
    part.resource
  ) {
    return contentText(part.resource as Record<string, unknown>);
  }

  if (part.type === "resource_link") {
    return String(part.uri);
  }

  return `[${String(part.type)}${part.mimeType ? ` ${String(part.mimeType)}` : ""}]`;
}

/** Reads a resource as text: its text parts, one after another. */
export async function readResource(
  name: string,
  uri: string,
  {
    signal,
    policy,
    timeoutMs = CALL_TIMEOUT_MS,
  }: McpCallOptions,
) {
  const client = await clientFor(name, policy);
  const result = await client.readResource(
    { uri },
    {
      signal,
      timeout: timeoutMs,
    },
  );

  return result.contents.map((content) => contentText(content as Record<string, unknown>)).join("\n\n");
}

/** A prompt's messages as text; with more than one message, each starts with who says it. */
export async function getPrompt({
  server,
  prompt,
  args,
  signal,
  policy,
  timeoutMs = CALL_TIMEOUT_MS,
}: McpCallOptions & {
  server: string;
  prompt: string;
  args: Record<string, string>;
}): Promise<string> {
  const client = await clientFor(server, policy);
  const result = await client.getPrompt(
    {
      name: prompt,
      arguments: args,
    },
    {
      signal,
      timeout: timeoutMs,
    },
  );
  const messages = result.messages.map((message) => ({
    role: message.role,
    text: contentText(message.content as Record<string, unknown>),
  }));
  if (messages.length === 1) {
    return messages[0].text;
  }

  return messages.map((message) => `${message.role}: ${message.text}`).join("\n\n");
}

/** Closes the connection to one server, if one is open; the next use connects again. */
export async function disconnect(name: string): Promise<void> {
  const open = connections.get(name);

  connections.delete(name);
  await open?.client.then((client) => client.close()).catch(() => {});
}

/** Closes every connection (when the server stops, and between tests). */
export async function closeAll(): Promise<void> {
  const open = [...connections.values()];

  connections.clear();
  await Promise.all(open.map((connection) => connection.client.then((client) => client.close()).catch(() => {})));
}
