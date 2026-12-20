// The MCP servers workflows may use, from a JSON file in the format Claude Desktop and Claude Code use:
//   { "mcpServers": { "<name>": { "command": "npx", "args": [...], "env": {...} }
//                     "<name>": { "url": "https://…/mcp", "headers": { "Authorization": "Bearer {{secret.TOKEN}}" } } } }
// Commands can only come from this file (edited by hand or on the settings page, see config-file.ts),
// never from a workflow, so importing a workflow can't start a program. Header and env values may use {{secret.NAME}}, which reads SECRET_NAME from the environment.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { MCP_SERVER_NAME } from "#lib/common/mcp.ts";

export interface StdioServer {
  type: "stdio";
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
}

export interface HttpServer {
  type: "http";
  url: string;
  headers: Record<string, string>;
}

export type McpServerConfig = StdioServer | HttpServer;

/** A server's name: also the first part of its tools' names in an Agent node. */
export const SERVER_NAME = MCP_SERVER_NAME;

/** Where the file is: MCP_CONFIG, or mcp.json next to the workflows folder (data/mcp.json by default). */
export function configPath(): string {
  if (process.env.MCP_CONFIG) return path.resolve(process.env.MCP_CONFIG);
  return path.join(path.dirname(path.resolve(process.env.WORKFLOWS_DIR || "data/workflows")), "mcp.json");
}

export class McpConfigError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function textMap(value: unknown, field: string): Record<string, string> {
  if (value === undefined) return {};
  if (!isObject(value) || !Object.values(value).every((v) => typeof v === "string")) {
    throw new McpConfigError(`${field} must be an object of text values.`);
  }
  return value as Record<string, string>;
}

/** Checks the file's contents and returns the servers by name. */
export function parseConfig(raw: unknown): Record<string, McpServerConfig> {
  if (!isObject(raw) || (raw.mcpServers !== undefined && !isObject(raw.mcpServers))) {
    throw new McpConfigError('The file must hold an object with an "mcpServers" object.');
  }
  const servers: Record<string, McpServerConfig> = {};
  for (const [name, value] of Object.entries((raw.mcpServers as Record<string, unknown>) ?? {})) {
    const field = `mcpServers.${name}`;
    if (!SERVER_NAME.test(name)) {
      throw new McpConfigError(`"${name}" isn't a usable server name: use up to 32 letters, digits, _ or -.`);
    }
    if (!isObject(value)) throw new McpConfigError(`${field} must be an object.`);
    if (typeof value.url === "string") {
      if (!/^https?:\/\//i.test(value.url))
        throw new McpConfigError(`${field}.url must start with http:// or https://.`);
      servers[name] = { type: "http", url: value.url, headers: textMap(value.headers, `${field}.headers`) };
    } else if (typeof value.command === "string" && value.command.trim()) {
      const args = value.args ?? [];
      if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) {
        throw new McpConfigError(`${field}.args must be a list of text.`);
      }
      if (value.cwd !== undefined && typeof value.cwd !== "string") {
        throw new McpConfigError(`${field}.cwd must be text.`);
      }
      servers[name] = {
        type: "stdio",
        command: value.command,
        args: args as string[],
        env: textMap(value.env, `${field}.env`),
        ...(value.cwd ? { cwd: value.cwd as string } : {}),
      };
    } else {
      throw new McpConfigError(`${field} needs a "url" (a remote server) or a "command" (a local one).`);
    }
  }
  return servers;
}

let cache: { file: string; mtimeMs: number; servers: Record<string, McpServerConfig> } | undefined;

/** Makes the next loadServers read the file again (after this app writes it). */
export function forgetLoadedServers(): void {
  cache = undefined;
}

/** The configured servers. No file means no servers. The file is read again when it changes. */
export async function loadServers(): Promise<Record<string, McpServerConfig>> {
  const file = configPath();
  let mtimeMs: number;
  try {
    mtimeMs = (await stat(file)).mtimeMs;
  } catch {
    cache = undefined;
    return {};
  }
  if (cache?.file === file && cache.mtimeMs === mtimeMs) return cache.servers;
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    throw new McpConfigError(`Couldn't read ${path.basename(file)}: ${(err as Error).message}`);
  }
  const servers = parseConfig(raw);
  cache = { file, mtimeMs, servers };
  return servers;
}
