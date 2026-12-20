// The MCP server form on the settings page: lists as text, one entry per line, to and from settings.
import type { McpServerSettings } from "#lib/common/mcp.ts";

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
    : { ...emptyForm(), name: server.name, type: "http", url: server.url, headers: pairs(server.headers, ": ") };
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
    : { name, type: "http", url: form.url.trim(), headers: parsePairs(form.headers, ":", "header") };
}

/** One line about a server: its command line, or its address. */
export function serverSummary(server: McpServerSettings): string {
  if (server.type === "http") return server.url;
  const quote = (a: string) => (/^[\w./:@=+-]+$/.test(a) ? a : JSON.stringify(a));
  return [server.command, ...server.args].map(quote).join(" ");
}
