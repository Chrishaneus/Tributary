// Runs the kinds that reach the web, code hosts, databases, files and MCP servers.
import type {
  BrowserConfig,
  DatabaseConfig,
  FileConfig,
  GitConfig,
  HttpConfig,
  McpConfig,
  RepositoryConfig,
  RssConfig,
} from "#lib/common/types";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { parseParams, runQuery } from "#lib/server/nodes/database/database.ts";
import { runFile } from "#lib/server/nodes/files/files.ts";
import { runGit } from "#lib/server/nodes/git";
import { runMcpTool } from "#lib/server/nodes/mcp.ts";
import { runRepository } from "#lib/server/nodes/repository.ts";
import { runBrowser } from "#lib/server/nodes/web/browser.ts";
import { runHttp } from "#lib/server/nodes/web/http.ts";
import { readFeed } from "#lib/server/nodes/web/rss.ts";
import { networkPolicy } from "#lib/server/security";
import { CHROMIUM_PATH } from "$app/env/private";

async function runHttpNode(
  config: HttpConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, outputs, signal, variables } = run;
  const result = await runHttp({
    config,
    input,
    outputs,
    signal,
    variables,
  });

  return { output: result.text, meta: result.meta };
}

async function runGitNode(
  config: GitConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runGit(
    {
      provider: config.provider,
      action: config.action,
      baseUrl: fill(config.baseUrl),
      repo: fill(config.repo),
      path: fill(config.path),
      ref: fill(config.ref),
      number: fill(config.number),
      title: fill(config.title),
      body: fill(config.body),
      sourceBranch: fill(config.sourceBranch),
      targetBranch: fill(config.targetBranch),
      diff: fill(config.diff),
      testPlan: fill(config.testPlan),
      since: fill(config.since),
      draft: config.draft,
      state: config.state,
      mergeMethod: config.mergeMethod,
      tokenSecret: config.tokenSecret,
    },
    signal,
    networkPolicy(),
  );

  return {
    output: result.text,
    meta: result.meta,
    itemFields: { [GIT_FIELDS[config.action]]: gitResult(config.action, result.text) },
  };
}

/** The field of an item that a Git node's result goes into when it runs once per item. */
const GIT_FIELDS: Record<GitConfig["action"], string> = {
  "get-file": "file",
  "list-issues": "issues",
  "get-issue": "issue",
  "create-issue": "issue",
  "get-pr": "pullRequest",
  "create-pr": "pullRequest",
  "update-pr": "pullRequest",
  "merge-pr": "pullRequest",
  comment: "comment",
  "comment-pr": "comment",
  "list-merged": "merged",
  "get-run": "run",
  "create-release": "release",
};

/** Everything but a file's text is JSON. */
const gitResult = (
  action: GitConfig["action"],
  text: string,
): unknown => (action === "get-file" ? text : JSON.parse(text));

async function runMcpNode(
  config: McpConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { node, context, signal, fill } = run;
  const result = await runMcpTool({
    config,
    render: fill,
    signal,
    policy: networkPolicy(),
    onToolCall: (call) =>
      context.emit({
        type: "node-tool-call",
        nodeId: node.id,
        call,
      }),
  });

  return { output: result.text, meta: result.meta };
}

async function runRssNode(
  config: RssConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await readFeed({
    url: fill(config.url),
    limit: config.limit,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runBrowserNode(
  config: BrowserConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runBrowser({
    request: {
      url: fill(config.url),
      action: config.action,
      selector: fill(config.selector),
      waitFor: fill(config.waitFor),
    },
    signal,
    policy: networkPolicy(),
    executablePath: CHROMIUM_PATH,
  });

  return { output: result.text, meta: result.meta };
}

async function runDatabaseNode(
  config: DatabaseConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const params = parseParams(fill(config.params));
  const result = await runQuery({
    config,
    params,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runFileNode(
  config: FileConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, fill } = run;
  const result = await runFile({
    config,
    filePath: fill(config.path),
    content: fill(config.content),
    input,
  });

  return { output: result.text, meta: result.meta };
}

async function runRepositoryNode(
  config: RepositoryConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { node, context, signal, fill } = run;
  const settings = {
    ...config,
    repository: fill(config.repository),
    branch: fill(config.branch),
    base: fill(config.base),
    workspace: fill(config.workspace),
    message: fill(config.message),
  };
  const result = await runRepository(settings, signal, (text) =>
    context.emit({
      type: "node-progress",
      nodeId: node.id,
      text,
    }),
  );

  return { output: result.text, meta: result.meta, itemFields: result.itemFields };
}

export const connectRunners: RunnersOf<
  "http" | "git" | "repository" | "browser" | "rss" | "database" | "file" | "mcp"
> = {
  http: runHttpNode,
  git: runGitNode,
  repository: runRepositoryNode,
  browser: runBrowserNode,
  rss: runRssNode,
  database: runDatabaseNode,
  file: runFileNode,
  mcp: runMcpNode,
};
