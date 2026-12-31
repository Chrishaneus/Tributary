// The MCP server form on the settings page: lists as text, one entry per line, to and from settings.
import type { McpOAuthApp, McpServerSettings } from "#lib/common/types.ts";

export interface McpServerForm {
  name: string;
  type: "stdio" | "http";
  command: string;
  /** One argument per line. */
  args: string;
  /** NAME=value, one per line. */
  env: string;
  cwd: string;
  url: string;
  /** Name: value, one per line. */
  headers: string;
  /** An OAuth app registered by hand: all empty when the server registers apps itself. */
  clientId: string;
  clientSecret: string;
  scope: string;
}

export const emptyForm = (): McpServerForm => ({
  name: "",
  type: "stdio",
  command: "",
  args: "",
  env: "",
  cwd: "",
  url: "",
  headers: "",
  clientId: "",
  clientSecret: "",
  scope: "",
});

const pairs = (values: Record<string, string>, sep: string) =>
  Object.entries(values)
    .map(([k, v]) => `${k}${sep}${v}`)
    .join("\n");

export function formFrom(server: McpServerSettings): McpServerForm {
  return server.type === "stdio"
    ? {
        ...emptyForm(),
        name: server.name,
        command: server.command,
        args: server.args.join("\n"),
        env: pairs(server.env, "="),
        cwd: server.cwd ?? "",
      }
    : {
        ...emptyForm(),
        name: server.name,
        type: "http",
        url: server.url,
        headers: pairs(server.headers, ": "),
        clientId: server.oauth?.clientId ?? "",
        clientSecret: server.oauth?.clientSecret ?? "",
        scope: server.oauth?.scope ?? "",
      };
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "");

/** NAME<sep>value lines as an object; a line without the separator throws. */
export function parsePairs(text: string, sep: "=" | ":", what: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of lines(text)) {
    const at = line.indexOf(sep);
    const name = line.slice(0, at).trim();
    if (at < 0 || !name) throw new Error(`Write each ${what} as NAME${sep === "=" ? "=" : ": "}value: "${line}".`);
    // Header values lose surrounding spaces, as in HTTP; env values are kept as typed.
    out[name] = sep === ":" ? line.slice(at + 1).trim() : line.slice(at + 1);
  }

  return out;
}

/** The settings to send; throws when a list can't be read. */
export function serverFrom(form: McpServerForm): McpServerSettings {
  const name = form.name.trim();
  return form.type === "stdio"
    ? {
        name,
        type: "stdio",
        command: form.command.trim(),
        args: lines(form.args),
        env: parsePairs(form.env, "=", "environment variable"),
        ...(form.cwd.trim() ? { cwd: form.cwd.trim() } : {}),
      }
    : {
        name,
        type: "http",
        url: form.url.trim(),
        headers: parsePairs(form.headers, ":", "header"),
        ...(form.clientId.trim() || form.clientSecret.trim() || form.scope.trim()
          ? { oauth: oauthApp({ clientId: form.clientId, clientSecret: form.clientSecret, scope: form.scope }) }
          : {}),
      };
}

/** An OAuth app with its fields trimmed and empty ones left out. */
function oauthApp(app: { clientId: string; clientSecret?: string; scope?: string }): McpOAuthApp {
  const secret = app.clientSecret?.trim();
  const scope = app.scope?.trim();
  return { clientId: app.clientId.trim(), ...(secret ? { clientSecret: secret } : {}), ...(scope ? { scope } : {}) };
}

/** One line about a server: its command line, or its address. */
export function serverSummary(server: McpServerSettings): string {
  if (server.type === "http") return server.url;
  const quote = (a: string) => (/^[\w./:@=+-]+$/.test(a) ? a : JSON.stringify(a));
  return [server.command, ...server.args].map(quote).join(" ");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isServer = (v: unknown) => isObject(v) && (typeof v.command === "string" || typeof v.url === "string");
const texts = (value: unknown): Record<string, string> =>
  isObject(value)
    ? Object.fromEntries(Object.entries(value).map(([k, x]) => [k, typeof x === "string" ? x : JSON.stringify(x)]))
    : {};

/** One server's settings from its JSON, in the shapes MCP clients use. */
function fromJson(name: string, entry: Record<string, unknown>): McpServerSettings {
  if (typeof entry.url === "string") {
    // Claude Code's "oauth": { "clientId": … }; other fields there (callbackPort) don't apply here.
    const oauth = isObject(entry.oauth) ? entry.oauth : {};
    const text = (x: unknown) => (typeof x === "string" ? x : undefined);
    const clientId = text(oauth.clientId)?.trim();
    return {
      name,
      type: "http",
      url: entry.url,
      headers: texts(entry.headers),
      ...(clientId
        ? { oauth: oauthApp({ clientId, clientSecret: text(oauth.clientSecret), scope: text(oauth.scope) }) }
        : {}),
    };
  }
  return {
    name,
    type: "stdio",
    command: String(entry.command),
    args: Array.isArray(entry.args) ? entry.args.map(String) : [],
    env: texts(entry.env),
    ...(typeof entry.cwd === "string" && entry.cwd ? { cwd: entry.cwd } : {}),
  };
}

/**
 * The servers in a pasted JSON snippet, as MCP servers' READMEs show them: Claude Desktop's
 * {"mcpServers": {...}}, VS Code's {"servers": {...}}, a bare "name": {...} entry, or one server's
 * settings without a name (its name is then empty). Throws when it finds none.
 */
export function parseServerSnippet(text: string): McpServerSettings[] {
  const trimmed = text.trim().replace(/,\s*$/, "");
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    try {
      // "name": { ... } without the braces around it.
      raw = JSON.parse(`{${trimmed}}`);
    } catch {
      throw new Error("That isn't JSON. Paste the server's settings as its README shows them.");
    }
  }

  if (isObject(raw) && isObject(raw.mcpServers)) {
    raw = raw.mcpServers;
  } else if (isObject(raw) && isObject(raw.servers)) {
    raw = raw.servers;
  }

  if (isServer(raw)) return [fromJson("", raw as Record<string, unknown>)];

  const servers = isObject(raw)
    ? Object.entries(raw)
        .filter(([, v]) => isServer(v))
        .map(([name, v]) => fromJson(name, v as Record<string, unknown>))
    : [];
  if (!servers.length) throw new Error('No servers in that JSON: each needs a "command" or a "url".');

  return servers;
}
