// Reads and changes the MCP servers file for the settings page. The rest of the file (other keys, and
// fields of a server this app doesn't use, such as Claude Desktop's) is kept as it is. Header values,
// env values whose names look like keys or passwords, and OAuth client secrets, are sent to the page as HIDDEN_VALUE unless
// they only use {{secret.NAME}}; sending HIDDEN_VALUE back keeps the value in the file.
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";
import { HIDDEN_VALUE, MCP_SERVER_NAME } from "#lib/common/mcp.ts";
import type { McpOAuthApp, McpServerSettings } from "#lib/common/types.ts";
import { configPath, forgetLoadedServers, McpConfigError, parseConfig } from "#lib/server/mcp/config.ts";
import type { McpServerConfig } from "#lib/server/mcp/types.ts";

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Env names that usually hold a key or a password. */
const SECRET_NAME = /token|key|secret|pass|auth|cred|cookie|session/i;
const usesSecret = (value: string) => /\{\{\s*secret\.[A-Za-z0-9_]+\s*\}\}/.test(value);

const hideHeader = (_name: string, value: string) => !usesSecret(value);
const hideEnv = (name: string, value: string) => SECRET_NAME.test(name) && !usesSecret(value);

function hide(values: Record<string, string>, shouldHide: (name: string, value: string) => boolean) {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, shouldHide(k, v) ? HIDDEN_VALUE : v]));
}

/** The file's contents. No file is an empty one; a file that isn't a JSON object throws. */
async function readRaw(file: string): Promise<Json> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new McpConfigError(`Couldn't read ${path.basename(file)}: ${(err as Error).message}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new McpConfigError(`${path.basename(file)} isn't valid JSON: ${(err as Error).message}`);
  }

  if (!isObject(raw)) throw new McpConfigError(`${path.basename(file)} must hold a JSON object.`);

  return raw;
}

/** Writes the file whole, through a temporary file, so a crash can't leave half of it. */
async function writeRaw(file: string, raw: Json): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFileWhole(file, JSON.stringify(raw, null, 2) + "\n", { mode: 0o600 });
  forgetLoadedServers();
}

/** The servers in the file as the settings page shows them, with key-like values hidden. */
export async function readServerSettings(): Promise<McpServerSettings[]> {
  const servers = parseConfig(await readRaw(configPath()));
  return Object.entries(servers).map(([name, s]) =>
    s.type === "http"
      ? {
          name,
          type: "http",
          url: s.url,
          headers: hide(s.headers, hideHeader),
          ...(s.oauth
            ? {
                oauth: {
                  ...s.oauth,
                  ...(s.oauth.clientSecret && !usesSecret(s.oauth.clientSecret) ? { clientSecret: HIDDEN_VALUE } : {}),
                },
              }
            : {}),
        }
      : {
          name,
          type: "stdio",
          command: s.command,
          args: s.args,
          env: hide(s.env, hideEnv),
          ...(s.cwd ? { cwd: s.cwd } : {}),
        },
  );
}

/** HIDDEN_VALUE values replaced with the ones in the file, under the same name. */
function restoreHidden(values: Record<string, string>, before: unknown, what: string): Record<string, string> {
  const old = isObject(before) ? before : {};
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => {
      if (v !== HIDDEN_VALUE) return [k, v];
      if (typeof old[k] !== "string") throw new McpConfigError(`Type the value of the ${what} ${k} again.`);
      return [k, old[k]];
    }),
  );
}

const textMap = (v: unknown): v is Record<string, string> =>
  isObject(v) && Object.values(v).every((x) => typeof x === "string");

/** The OAuth app the page sent; none when it has no client ID. */
function checkOAuthApp(o: unknown): McpOAuthApp | undefined {
  if (o === undefined) return undefined;

  if (
    !isObject(o) ||
    !["clientId", "clientSecret", "scope"].every((k) => o[k] === undefined || typeof o[k] === "string")
  ) {
    throw new McpConfigError("The OAuth client ID, secret and scopes must be text.");
  }

  const clientId = (o.clientId as string | undefined)?.trim() ?? "";
  const clientSecret = (o.clientSecret as string | undefined)?.trim() ?? "";
  const scope = (o.scope as string | undefined)?.trim() ?? "";
  if (!clientId) {
    if (clientSecret || scope) {
      throw new McpConfigError("Enter the OAuth client ID that goes with the secret or scopes.");
    }
    return undefined;
  }

  return { clientId, ...(clientSecret ? { clientSecret } : {}), ...(scope ? { scope } : {}) };
}

/** Checks what the page sent, with messages that name the page's fields. */
function checkSettings(s: unknown): McpServerSettings {
  if (!isObject(s)) throw new McpConfigError("Send the server's settings.");

  if (typeof s.name !== "string" || !MCP_SERVER_NAME.test(s.name)) {
    throw new McpConfigError("Give the server a name of up to 32 letters, digits, _ or -.");
  }

  if (s.type === "stdio") {
    if (typeof s.command !== "string" || !s.command.trim()) throw new McpConfigError("Enter the command to run.");

    if (!Array.isArray(s.args) || !s.args.every((a) => typeof a === "string")) {
      throw new McpConfigError("The arguments must be text.");
    }

    if (!textMap(s.env)) throw new McpConfigError("The environment variables must be text.");
    if (s.cwd !== undefined && typeof s.cwd !== "string") throw new McpConfigError("The folder must be text.");

    return {
      name: s.name,
      type: "stdio",
      command: s.command.trim(),
      args: s.args,
      env: s.env,
      ...(s.cwd?.trim() ? { cwd: s.cwd.trim() } : {}),
    };
  }

  if (s.type === "http") {
    if (typeof s.url !== "string" || !/^https?:\/\/[^/\s]+/i.test(s.url.trim())) {
      throw new McpConfigError("Enter the server's address, starting with http:// or https://.");
    }

    if (!textMap(s.headers)) throw new McpConfigError("The headers must be text.");

    const oauth = checkOAuthApp(s.oauth);
    return { name: s.name, type: "http", url: s.url.trim(), headers: s.headers, ...(oauth ? { oauth } : {}) };
  }

  throw new McpConfigError("Pick whether the server is local (a command) or remote (an address).");
}

/** The fields this app writes; a server's other fields are kept. */
const MANAGED = ["type", "command", "args", "env", "cwd", "url", "headers", "oauth"];

/** The file's "oauth" entry: the app the page sent, with a hidden secret restored and other keys kept. */
function oauthEntry(app: McpOAuthApp | undefined, before: unknown): Json | undefined {
  const old = isObject(before) ? before : {};
  const kept = Object.fromEntries(
    Object.entries(old).filter(([k]) => !["clientId", "clientSecret", "scope"].includes(k)),
  );
  if (!app) return Object.keys(kept).length ? kept : undefined;

  let clientSecret = app.clientSecret;
  if (clientSecret === HIDDEN_VALUE) {
    // A secret for another client ID isn't this one's.
    if (typeof old.clientSecret !== "string" || old.clientId !== app.clientId) {
      throw new McpConfigError("Type the OAuth client secret again.");
    }
    clientSecret = old.clientSecret;
  }

  return {
    ...kept,
    clientId: app.clientId,
    ...(clientSecret ? { clientSecret } : {}),
    ...(app.scope ? { scope: app.scope } : {}),
  };
}

/** The file's servers object; a file whose "mcpServers" isn't an object can't be changed. */
function serversOf(raw: Json): Json {
  if (raw.mcpServers !== undefined && !isObject(raw.mcpServers)) {
    throw new McpConfigError("The file's \"mcpServers\" isn't an object; fix the file first.");
  }
  return (raw.mcpServers as Json | undefined) ?? {};
}

/**
 * The file entry for what the page sent: hidden values filled in from the saved server previousName,
 * and that server's fields this app doesn't use kept.
 */
function entryFor(settings: McpServerSettings, servers: Json, previousName?: string): Json {
  if (previousName !== undefined && !(previousName in servers)) {
    throw new McpConfigError(`There's no MCP server called "${previousName}" any more.`);
  }

  const before = previousName !== undefined && isObject(servers[previousName]) ? servers[previousName] : {};
  const kept = Object.fromEntries(Object.entries(before).filter(([k]) => !MANAGED.includes(k)));
  const oauth = settings.type === "http" ? oauthEntry(settings.oauth, before.oauth) : undefined;
  return settings.type === "stdio"
    ? {
        ...kept,
        command: settings.command,
        ...(settings.args.length ? { args: settings.args } : {}),
        ...(Object.keys(settings.env).length ? { env: restoreHidden(settings.env, before.env, "variable") } : {}),
        ...(settings.cwd ? { cwd: settings.cwd } : {}),
      }
    : {
        ...kept,
        // Claude Code needs the type for a remote server; Claude Desktop ignores it.
        type: "http",
        url: settings.url,
        ...(Object.keys(settings.headers).length
          ? { headers: restoreHidden(settings.headers, before.headers, "header") }
          : {}),
        ...(oauth ? { oauth } : {}),
      };
}

/**
 * What the page sent, as the server it would save, without saving it (to test it first). Hidden values
 * come from the saved server previousName.
 */
export async function draftServer(input: unknown, previousName?: string): Promise<McpServerConfig> {
  const settings = checkSettings(input);
  const entry = entryFor(settings, serversOf(await readRaw(configPath())), previousName);
  return parseConfig({ mcpServers: { [settings.name]: entry } })[settings.name];
}

/**
 * Adds a server (previousName undefined) or changes one, possibly renaming it in place. Returns the
 * server as the page shows it.
 */
export async function saveServer(input: unknown, previousName?: string): Promise<McpServerSettings> {
  const settings = checkSettings(input);
  const file = configPath();
  const raw = await readRaw(file);
  const servers = serversOf(raw);
  if (settings.name !== previousName && settings.name in servers) {
    throw new McpConfigError(`There's already a server called "${settings.name}".`);
  }

  const entry = entryFor(settings, servers, previousName);

  // A renamed server keeps its place in the file.
  const next: Json = {};
  for (const [name, value] of Object.entries(servers)) {
    if (name === previousName) {
      next[settings.name] = entry;
    } else {
      next[name] = value;
    }
  }

  if (previousName === undefined) next[settings.name] = entry;

  // The whole file must still be one this app can use.
  parseConfig({ ...raw, mcpServers: next });
  await writeRaw(file, { ...raw, mcpServers: next });

  return (await readServerSettings()).find((s) => s.name === settings.name)!;
}

/** Removes a server from the file. */
export async function removeServer(name: string): Promise<void> {
  const file = configPath();
  const raw = await readRaw(file);
  const servers = isObject(raw.mcpServers) ? raw.mcpServers : {};
  if (!(name in servers)) throw new McpConfigError(`There's no MCP server called "${name}".`);

  const { [name]: _removed, ...rest } = servers;
  await writeRaw(file, { ...raw, mcpServers: rest });
}

/** A Host header that names this machine: localhost, 127.x.x.x or [::1], with or without a port. */
const LOOPBACK_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;

/**
 * Whether this request may change the servers file. A server with a command runs a program, so without
 * a password only requests addressed to this machine by a loopback name may: a page that rebinds its own
 * hostname to 127.0.0.1 (DNS rebinding) passes the same-origin check, but its Host header gives it away.
 */
export function mayChangeServers(host: string | null, passwordSet: boolean): boolean {
  if (passwordSet) return true;
  return LOOPBACK_HOST.test(host ?? "");
}
