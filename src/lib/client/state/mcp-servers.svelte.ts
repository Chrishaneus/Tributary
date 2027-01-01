import { api } from "#lib/client/api/endpoints.ts";
import type { McpServerInfo } from "#lib/client/api/types.ts";

/** How long the list is used before it's read again: the servers file can also be edited by hand. */
const FRESH_MS = 30_000;

/** The MCP servers nodes can use, as the server last listed them. */
export const mcpServers = $state({
  /** Goes up when the settings page changes the servers file, so lists of a server's tools are read again. */
  version: 0,
  /** Null until they're first listed. */
  list: null as McpServerInfo[] | null,
  /** Where the servers file is. */
  file: "",
  /** Why they couldn't be listed, if they couldn't. */
  error: "",
  /** Whether this app offers its own workflows over MCP; null when unknown. */
  serving: null as boolean | null,
});

let readAt = -Infinity;
let reading: Promise<void> | undefined;

async function read(): Promise<void> {
  const version = mcpServers.version;
  try {
    const { servers, file, error = "", serving } = await api.listMcpServers();
    if (version !== mcpServers.version) {
      return;
    }

    Object.assign(mcpServers, {
      list: servers,
      file,
      error,
      serving,
    });
    readAt = Date.now();
  } catch (error) {
    if (version === mcpServers.version) {
      Object.assign(mcpServers, {
        list: [],
        error: (error as Error).message,
        serving: null,
      });
    }
  }
}

/** Lists the servers, unless that was done a moment ago. The list from before shows meanwhile. */
export function loadMcpServers(): Promise<void> {
  if (reading) {
    return reading;
  }

  if (Date.now() - readAt < FRESH_MS) {
    return Promise.resolve();
  }

  const current = read().finally(() => {
    if (reading === current) {
      reading = undefined;
    }
  });

  reading = current;

  return current;
}

/** Reads the list again after the settings page changed the servers file. */
export function mcpServersChanged(): void {
  mcpServers.version++;
  readAt = -Infinity;
  reading = undefined;
  void loadMcpServers();
}
