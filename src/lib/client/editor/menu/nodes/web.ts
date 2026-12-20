import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { openUrlEntry } from "#lib/client/editor/menu/nodes/shared.ts";
import type { GitConfig } from "#lib/common/types.ts";

export const browserItems: NodeMenuItems<"browser"> = (ctx) => [openUrlEntry(ctx, ctx.config.url)];

export const rssItems: NodeMenuItems<"rss"> = (ctx) => [openUrlEntry(ctx, ctx.config.url, "Open feed")];

/**
 * The web address the node works on: the repository on github.com, gitlab.com or the node's own GitLab
 * server, or on Phabricator the task or revision it names (or else the server).
 */
export function repositoryUrl(config: GitConfig): string {
  // The API URL field holds the API's address; the web pages are on the same server without its path.
  const server = config.baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/api(\/v4)?$/, "");
  if (config.provider === "phabricator") {
    if (!server) return "";
    const n = config.number.trim();
    const object = /^[TD]\d+$/i.test(n)
      ? n.toUpperCase()
      : /^\d+$/.test(n) && config.action !== "comment"
        ? `D${n}`
        : "";
    return object && config.action !== "list-issues" && config.action !== "create-issue"
      ? `${server}/${object}`
      : server;
  }
  if (!config.repo.trim()) return "";
  const web = config.provider === "github" ? "https://github.com" : server || "https://gitlab.com";
  return `${web}/${config.repo.trim()}`;
}

export const gitItems: NodeMenuItems<"git"> = (ctx) => [
  openUrlEntry(
    ctx,
    repositoryUrl(ctx.config),
    ctx.config.provider === "phabricator" ? "Open on Phabricator" : "Open repository",
  ),
];
