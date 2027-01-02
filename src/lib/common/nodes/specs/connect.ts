// The kinds that reach the web, code hosts, databases, files and MCP servers.
import type {
  BrowserConfig,
  DatabaseConfig,
  FileConfig,
  GitConfig,
  HttpConfig,
  McpConfig,
  RepositoryConfig,
  RssConfig,
  Report,
} from "#lib/common/types";
import type { SpecsOf } from "#lib/common/nodes/specs/types.ts";
import {
  FILE_ENCODINGS,
  MAX_DB_ROWS,
  MAX_FEED_ITEMS,
} from "#lib/common/constants";
import {
  checkFolderPath,
  filled,
  wholeNumberInRange,
  required,
  secretName,
  templated,
} from "#lib/common/validation/setting-checks.ts";

/** What to enter when a Git action needs a number and has none. */
function missingNumberMessage(
  provider: GitConfig["provider"],
  action: GitConfig["action"],
): string {
  if (action === "get-run") {
    return "Enter the run's number.";
  }

  const issue = action === "comment" || action === "get-issue";
  if (provider === "phabricator") {
    if (action === "get-issue") {
      return "Enter the task (T12).";
    }

    return issue ? "Enter the task or revision (T12 or D34)." : "Enter the revision (D34).";
  }

  return issue ? "Enter the issue number." : "Enter the pull request number.";
}

function checkHttp(
  config: HttpConfig,
  at: Report,
): void {
  const url = config.url.trim();
  if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
    at("error", "The URL must start with http:// or https://.");
  }

  // Headers with placeholders can only be checked once the run fills them in.
  if (config.headers.trim() && !templated(config.headers)) {
    try {
      const parsed = JSON.parse(config.headers);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new Error();
      }
    } catch {
      at("error", 'Headers must be a JSON object, for example {"Accept": "application/json"}.');
    }
  }
}

/** What Phabricator needs, or can't do, that GitHub and GitLab can. */
function checkPhabricator(
  config: GitConfig,
  at: Report,
): void {
  required(config.baseUrl, "Enter the Phabricator server's address.", at);
  if (config.action === "get-file") {
    at("error", "Reading a file isn't available for Phabricator.");
  }

  if (config.action === "comment-pr") {
    at("error", 'On Phabricator, use "Comment on a task or revision" with the revision (D34).');
  }

  if (config.action === "merge-pr") {
    at("error", "Phabricator revisions are landed from a working copy (arc land), not through its API.");
  }

  if (config.action === "get-run") {
    at("error", "Phabricator doesn't keep CI logs.");
  }

  if (config.action === "create-release") {
    at("error", "Phabricator has no releases.");
  }

  if (config.action === "create-pr") {
    required(config.diff, "Enter the diff to make the revision from, such as {{input}}.", at);
    required(config.title, "Enter the revision title.", at);
    if (!filled(config.testPlan)) {
      at("warning", "Most Phabricator servers require a test plan.");
    }
  }

  if (config.action === "update-pr" && filled(config.targetBranch)) {
    at("error", "Phabricator revisions have no target branch to change.");
  }

  required(config.tokenSecret, "Phabricator needs a token secret (a Conduit API token).", at);
  const number = config.number.trim();
  if (number && !templated(number)) {
    if (config.action === "comment" && !/^[TD]\d+$/i.test(number)) {
      at("error", "Enter the task or revision as T12 or D34.");
    } else if (config.action === "get-issue" && !/^T?\d+$/i.test(number)) {
      at("error", "Enter the task as T12.");
    } else if (
      (config.action === "get-pr" || config.action === "update-pr") &&
      !/^D?\d+$/i.test(number)
    ) {
      at("error", "Enter the revision as D34.");
    }
  }
}

/** Checks a new pull request on GitHub or GitLab; Phabricator makes revisions from a diff instead. */
function checkNewPullRequest(
  config: GitConfig,
  at: Report,
): void {
  required(config.sourceBranch, "Enter the branch with the changes.", at);
  required(config.title, "Enter the pull request title.", at);

  if (
    filled(config.sourceBranch) &&
    config.sourceBranch.trim() === config.targetBranch.trim() &&
    !templated(config.sourceBranch)
  ) {
    at("error", "The branch with the changes and the target branch must differ.");
  }
}

/** The texts that the smaller actions can't do without. */
function checkContents(
  config: GitConfig,
  at: Report,
): void {
  if (config.action === "create-issue" && !filled(config.title)) {
    at("error", "Enter the issue title.");
  }

  if (config.action === "list-merged") {
    required(config.since, "Enter the day to start after, such as 2027-01-31.", at);
  }

  if (config.action === "create-release") {
    required(config.ref, "Enter the release's tag.", at);
  }

  if (
    (config.action === "comment" || config.action === "comment-pr") &&
    !filled(config.body)
  ) {
    at("error", "Enter the comment.");
  }
}

function checkGit(
  config: GitConfig,
  at: Report,
): void {
  const phabricator = config.provider === "phabricator";
  const byAddress = config.provider === "auto";
  if (phabricator) {
    checkPhabricator(config, at);
  } else if (byAddress) {
    required(config.repo, "Enter the address of the repository, issue or pull request.", at);
  } else if (!filled(config.repo)) {
    at(
      "error",
      config.provider === "github" ? "Enter the repository as owner/name." : "Enter the project as group/name.",
    );
  }

  if (
    config.action === "get-file" &&
    !phabricator &&
    !filled(config.path)
  ) {
    at("error", "Enter the file path.");
  }

  if (
    ["get-issue", "get-pr", "comment", "comment-pr", "update-pr", "merge-pr", "get-run"].includes(config.action) &&
    !byAddress &&
    !filled(config.number)
  ) {
    at("error", missingNumberMessage(config.provider, config.action));
  }

  checkContents(config, at);
  if (
    config.action === "merge-pr" &&
    config.provider === "gitlab" &&
    config.mergeMethod === "rebase"
  ) {
    at("error", "GitLab can't rebase while merging; the project's merge method decides that. Pick merge or squash.");
  }

  if (config.action === "create-pr" && !phabricator) {
    checkNewPullRequest(config, at);
  }

  if (
    config.action === "update-pr" &&
    !filled(config.title) &&
    !filled(config.body) &&
    !filled(config.targetBranch) &&
    !config.state
  ) {
    at("error", "Enter at least one change: a new title, description, target branch, or close or reopen.");
  }

  const writes = ["create-issue", "comment", "comment-pr", "create-pr", "update-pr", "merge-pr", "create-release"];
  if (
    writes.includes(config.action) &&
    !phabricator &&
    !byAddress &&
    !filled(config.tokenSecret)
  ) {
    at("error", "Changing things on the server needs a token secret.");
  }

  if (config.tokenSecret) {
    secretName("token", config.tokenSecret, at);
  }

  if (
    config.baseUrl.trim() &&
    !/^https?:\/\//i.test(config.baseUrl.trim()) &&
    !config.baseUrl.trim().startsWith("{{")
  ) {
    at("error", "The API URL must start with http:// or https://.");
  }
}

function checkMcp(
  config: McpConfig,
  at: Report,
): void {
  if (!config.server.trim()) {
    at("error", "Pick an MCP server.");
  } else if (config.action === "tool" && !config.tool.trim()) {
    at("error", "Pick a tool.");
  } else if (config.action === "resource" && !config.uri.trim()) {
    at("error", "Pick a resource or enter its URI.");
  } else if (config.action === "prompt" && !config.prompt.trim()) {
    at("error", "Pick a prompt.");
  }

  if (config.action !== "resource") {
    try {
      const args: unknown = JSON.parse(config.arguments.trim() || "{}");
      if (
        typeof args !== "object" ||
        args === null ||
        Array.isArray(args)
      ) {
        at("error", "The arguments must be a JSON object, such as {}.");
      }
    } catch {
      at("error", 'The arguments aren\'t valid JSON. Put placeholders inside quotes: "{{input}}".');
    }
  }

  if (!wholeNumberInRange(config.timeoutSeconds, 0, 3600)) {
    at("error", "Set a time limit between 0 and 3600 seconds (0 for the default).");
  }
}

function checkRss(
  config: RssConfig,
  at: Report,
): void {
  const url = config.url.trim();
  if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
    at("error", "The feed URL must start with http:// or https://.");
  }

  if (!wholeNumberInRange(config.limit, 1, MAX_FEED_ITEMS)) {
    at("error", `Keep between 1 and ${MAX_FEED_ITEMS} items.`);
  }
}

function checkBrowser(
  config: BrowserConfig,
  at: Report,
): void {
  const url = config.url.trim();
  if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
    at("error", "The URL must start with http:// or https://.");
  }

  if (config.action === "selector" && !config.selector.trim()) {
    at("error", "Enter a CSS selector.");
  }
}

function checkDatabase(
  config: DatabaseConfig,
  at: Report,
): void {
  required(config.query, "Enter the SQL query.", at);

  if (/\{\{/.test(config.query)) {
    at(
      "error",
      "Don't put placeholders in the SQL; use $1, $2… (Postgres) or ? (SQLite) and list the values under Parameters.",
    );
  }

  if (!wholeNumberInRange(config.maxRows, 1, MAX_DB_ROWS)) {
    at("error", `Return between 1 and ${MAX_DB_ROWS} rows.`);
  }

  if (config.engine === "sqlite" && !config.sqlitePath.trim()) {
    at("error", "Enter the SQLite file, inside the files folder.");
  }

  if (config.engine === "postgres") {
    secretName("connection", config.connectionSecret, at);
  }
}

function checkFile(
  config: FileConfig,
  at: Report,
): void {
  if (config.action !== "list") {
    required(config.path, "Enter the file path, such as reports/today.txt.", at);
  }

  checkFolderPath(config.path, at);
}

function checkRepository(
  config: RepositoryConfig,
  at: Report,
): void {
  if (config.action === "list") {
    return;
  }

  if (config.action === "prepare") {
    required(config.repository, "Enter the repository, as it's named under Settings › Repositories.", at);
    return;
  }

  required(
    config.workspace,
    "Enter the output of the node that prepared the repository, such as {{node.prepare}}.",
    at,
  );
  if (config.action === "commit") {
    required(config.message, "Enter the commit message.", at);
  }
}

export const connectSpecs: SpecsOf<"http" | "git" | "repository" | "browser" | "rss" | "database" | "file" | "mcp"> = {
  http: {
    canRetry: true,
    canRunPerItem: true,
    templated: ["url", "headers", "body"],
    choices: { method: ["GET", "POST", "PUT", "DELETE"] },
    check: checkHttp,
  },
  git: {
    canRunPerItem: true,
    templated: [
      "baseUrl",
      "repo",
      "path",
      "ref",
      "number",
      "title",
      "body",
      "sourceBranch",
      "targetBranch",
      "diff",
      "testPlan",
      "since",
    ],
    choices: {
      provider: ["github", "gitlab", "phabricator", "auto"],
      action: [
        "get-file",
        "list-issues",
        "get-issue",
        "get-pr",
        "create-issue",
        "comment",
        "comment-pr",
        "create-pr",
        "update-pr",
        "merge-pr",
        "list-merged",
        "get-run",
        "create-release",
      ],
      state: ["", "close", "reopen"],
      mergeMethod: ["merge", "squash", "rebase"],
    },
    check: checkGit,
  },
  repository: {
    canRunPerItem: true,
    templated: ["repository", "branch", "base", "workspace", "message"],
    choices: { action: ["list", "prepare", "test", "diff", "commit", "push", "remove"] },
    check: checkRepository,
  },
  browser: {
    canRetry: true,
    templated: ["url", "selector", "waitFor"],
    choices: { action: ["text", "html", "selector", "links"] },
    check: checkBrowser,
  },
  rss: {
    templated: ["url"],
    check: checkRss,
  },
  database: {
    templated: ["params"],
    choices: { engine: ["postgres", "sqlite"] },
    check: checkDatabase,
  },
  file: {
    templated: ["path", "content"],
    choices: { action: ["read", "write", "append", "list"], encoding: FILE_ENCODINGS },
    check: checkFile,
  },
  mcp: {
    templated: ["arguments", "uri"],
    choices: { action: ["tool", "resource", "prompt"] },
    check: checkMcp,
  },
};
