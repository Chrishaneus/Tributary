// Connects to the configured MCP servers, lists their tools and calls them. One connection per server is
// kept open and reused; it's replaced when the server's settings change or the connection fails.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadServers, type McpServerConfig } from "#lib/server/mcp/config.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";

/** A tool as a server describes it. */
export interface McpTool {
  name: string;
  description?: string;
  inputSchema: { type: "object"; properties?: Record<string, unknown>; required?: string[]; [k: string]: unknown };
}

const CONNECT_TIMEOUT_MS = 30_000;
/** How long one tool call may take, unless the node says otherwise. */
export const CALL_TIMEOUT_MS = 120_000;

const fillAll = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fillSecrets(v)]));

/** fetch for remote servers, under the same network rules as HTTP nodes. */
function policedFetch(policy: NetPolicy) {
  return async (url: string | URL, init?: RequestInit): Promise<Response> =>
    guardedFetch(
      String(url),
      {
        method: init?.method ?? "GET",
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: typeof init?.body === "string" ? init.body : undefined,
        signal: init?.signal ?? new AbortController().signal,
      },
      policy,
    );
}

interface Connection {
  key: string;
  client: Promise<Client>;
  /** The server's tools, once listed. */
  tools?: Promise<McpTool[]>;
}

const connections = new Map<string, Connection>();

/** How to reach a server: start its command, or call its address. */
function transportFor(server: McpServerConfig, policy: NetPolicy) {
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
        fetch: policedFetch(policy),
      });
}

const newClient = () => new Client({ name: "tributary", version: "1.0.0" });
const connectError = (name: string, err: Error) =>
  new Error(`Couldn't connect to the MCP server "${name}": ${err.message}`);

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
export async function probeServer(name: string, server: McpServerConfig, policy: NetPolicy): Promise<McpTool[]> {
  const client = newClient();
  try {
    await client.connect(transportFor(server, policy), { timeout: CONNECT_TIMEOUT_MS }).catch((err: Error) => {
      throw connectError(name, err);
    });
    return await allTools(client);
  } finally {
    await client.close().catch(() => {});
  }
}

async function connect(name: string, server: McpServerConfig, policy: NetPolicy): Promise<Client> {
  const client = newClient();
  const transport = transportFor(server, policy);
  client.onclose = () => {
    if (connections.get(name)?.client === pending) connections.delete(name);
  };
  const pending = client
    .connect(transport, { timeout: CONNECT_TIMEOUT_MS })
    .then(() => client)
    .catch(async (err: Error) => {
      connections.delete(name);
      await client.close().catch(() => {});
      throw connectError(name, err);
    });
  return pending;
}

/** The open connection to a server, connecting first if needed. */
async function clientFor(name: string, policy: NetPolicy): Promise<Client> {
  return (await connectionFor(name, policy)).client;
}

async function connectionFor(name: string, policy: NetPolicy): Promise<Connection> {
  const servers = await loadServers();
  const server = servers[name];
  if (!server) {
    throw new Error(`There's no MCP server called "${name}". Add it to the MCP servers file, or pick another.`);
  }
  // Reconnect when the settings or the network rules changed.
  const key = JSON.stringify([server, policy]);
  const open = connections.get(name);
  if (open?.key === key) return open;
  if (open) void open.client.then((c) => c.close()).catch(() => {});
  const connection: Connection = { key, client: connect(name, server, policy) };
  connections.set(name, connection);
  return connection;
}

/** The configured server names, and whether each is local (stdio) or remote (http). */
export async function listServers(): Promise<{ name: string; type: McpServerConfig["type"] }[]> {
  return Object.entries(await loadServers()).map(([name, s]) => ({ name, type: s.type }));
}

/** A server's tools (all pages), listed once per connection. */
export async function listTools(name: string, policy: NetPolicy): Promise<McpTool[]> {
  const connection = await connectionFor(name, policy);
  connection.tools ??= connection.client.then(allTools).catch((err) => {
    connection.tools = undefined;
    throw err;
  });
  return connection.tools;
}

/** Turns a tool result into text: structured content as JSON, otherwise the text parts joined. */
export function resultText(result: Record<string, unknown>): string {
  if (result.structuredContent !== undefined) return JSON.stringify(result.structuredContent, null, 2);
  // Servers on the oldest protocol version answer with toolResult.
  if (result.toolResult !== undefined) return JSON.stringify(result.toolResult, null, 2);
  const parts = Array.isArray(result.content) ? (result.content as Record<string, unknown>[]) : [];
  return parts
    .map((p) => {
      if (p.type === "text") return String(p.text);
      if (p.type === "resource" && typeof (p.resource as { text?: unknown })?.text === "string") {
        return (p.resource as { text: string }).text;
      }
      if (p.type === "resource_link") return String(p.uri);
      return `[${String(p.type)}${p.mimeType ? ` ${String(p.mimeType)}` : ""}]`;
    })
    .join("\n");
}

/** Calls a tool and returns its result as text. A result the server marks as an error throws. */
export async function callTool(
  server: string,
  tool: string,
  args: Record<string, unknown>,
  { signal, policy, timeoutMs = CALL_TIMEOUT_MS }: { signal: AbortSignal; policy: NetPolicy; timeoutMs?: number },
): Promise<string> {
  const client = await clientFor(server, policy);
  const result = await client.callTool({ name: tool, arguments: args }, undefined, { signal, timeout: timeoutMs });
  const text = resultText(result);
  if (result.isError) throw new Error(text || `The tool "${tool}" failed.`);
  return text;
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
  await Promise.all(open.map((c) => c.client.then((client) => client.close()).catch(() => {})));
}
