import type { NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import { openUrlEntry } from "#lib/client/editor/menu/nodes/shared.ts";
import type { GitConfig } from "#lib/common/types.ts";

export const browserItems: NodeMenuItems<"browser"> = (ctx) => [openUrlEntry(ctx, ctx.config.url)];

export const rssItems: NodeMenuItems<"rss"> = (ctx) => [openUrlEntry(ctx, ctx.config.url, "Open feed")];

/** The repository's web address: github.com, gitlab.com, or the node's own GitLab server. */
export function repositoryUrl(config: GitConfig): string {
  if (!config.repo.trim()) return "";
  const server =
    config.provider === "github"
      ? "https://github.com"
      : config.baseUrl.trim().replace(/\/+$/, "") || "https://gitlab.com";
  return `${server}/${config.repo.trim()}`;
}

export const gitItems: NodeMenuItems<"git"> = (ctx) => [
  openUrlEntry(ctx, repositoryUrl(ctx.config), "Open repository"),
];
