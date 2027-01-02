import { openUrlEntry } from "#lib/client/editor/menu/nodes/shared.ts";
import type { NodeMenuItems } from "#lib/client/editor/menu/types.ts";
import type { GitConfig } from "#lib/common/types";

export const browserItems: NodeMenuItems<"browser"> = (context) => [openUrlEntry(context, context.config.url)];

export const rssItems: NodeMenuItems<"rss"> = (context) => [openUrlEntry(context, context.config.url, "Open feed")];

/** The task or revision a Phabricator node names (T12, D34), or "" when its number isn't one. */
function phabricatorObject(
  number: string,
  action: GitConfig["action"],
): string {
  if (/^[TD]\d+$/i.test(number)) {
    return number.toUpperCase();
  }

  // A bare number is a revision, except for comments, which go to tasks too.
  return /^\d+$/.test(number) && action !== "comment" ? `D${number}` : "";
}

/**
 * The web address the node works on: the repository on github.com, gitlab.com or the node's own GitLab
 * server, or on Phabricator the task or revision it names (or else the server).
 */
export function repositoryUrl(config: GitConfig): string {
  if (config.provider === "auto") {
    return /^https?:\/\//i.test(config.repo.trim()) ? config.repo.trim() : "";
  }

  // The API URL field holds the API's address; the web pages are on the same server without its path.
  const server = config.baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/api(\/v4)?$/, "");
  if (config.provider === "phabricator") {
    if (!server) {
      return "";
    }

    const object = phabricatorObject(config.number.trim(), config.action);

    return object && config.action !== "list-issues" && config.action !== "create-issue"
      ? `${server}/${object}`
      : server;
  }

  if (!config.repo.trim()) {
    return "";
  }

  const web = config.provider === "github" ? "https://github.com" : server || "https://gitlab.com";

  return `${web}/${config.repo.trim()}`;
}

export const gitItems: NodeMenuItems<"git"> = (context) => [
  openUrlEntry(
    context,
    repositoryUrl(context.config),
    context.config.provider === "phabricator" ? "Open on Phabricator" : "Open repository",
  ),
];
